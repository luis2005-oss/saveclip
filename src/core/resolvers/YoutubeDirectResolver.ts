import { AppError } from '../api/errors';
import { validateDownloadUrl } from '../security/validateUrl';
import { useAccountStore } from '@/features/account/account.store';
import { useSessionStore } from '@/features/auth/session.store';
import type {
  LockedResolverFormat,
  ResolverContext,
  ResolverFormat,
  ResolverResult,
} from './ResolverChain';

const YT_ID_RE =
  /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})/i;

export function extractYoutubeId(url: string): string | null {
  return YT_ID_RE.exec(url)?.[1] ?? null;
}

type InnerTubeClient = {
  clientName: string;
  clientVersion: string;
  userAgent: string;
  extra: Record<string, unknown>;
};

const CLIENTS: readonly InnerTubeClient[] = [
  {
    clientName: 'ANDROID_VR',
    clientVersion: '1.60.19',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    extra: { androidSdkVersion: 32, osName: 'Android', osVersion: '12L' },
  },
  {
    clientName: 'IOS',
    clientVersion: '19.29.1',
    userAgent: 'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)',
    extra: { deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '17.5.1' },
  },
  {
    clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
    clientVersion: '2.0',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    extra: {},
  },
];

type InnerTubeFormat = {
  itag?: number;
  url?: string;
  mimeType?: string;
  bitrate?: number;
  width?: number;
  height?: number;
  contentLength?: string;
  qualityLabel?: string;
};

type InnerTubeResponse = {
  playabilityStatus?: { status?: string; reason?: string };
  videoDetails?: {
    videoId?: string;
    title?: string;
    lengthSeconds?: string;
    thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
  };
  streamingData?: {
    formats?: InnerTubeFormat[];
    adaptiveFormats?: InnerTubeFormat[];
  };
};

function mimeBase(mimeType: string | undefined): string {
  return (mimeType ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

function sizeOf(f: InnerTubeFormat): number | null {
  const n = Number(f.contentLength);
  return Number.isFinite(n) && n > 0 ? n : null;
}

type YoutubeDirectOptions = {
  fetchImpl?: typeof fetch;
  getLimits?: () => { maxVideoHeight: number | null; maxAudioBitrate: number | null };
};

/**
 * Respaldo directo en el dispositivo para YouTube: consulta InnerTube usando la IP residencial/móvil
 * del propio teléfono cuando la IP del servidor en la nube es bloqueada por YouTube.
 */
export function createYoutubeDirectResolver({
  fetchImpl = fetch,
  getLimits = () => {
    const role = useSessionStore.getState().user?.role ?? useAccountStore.getState().role;
    return role === 'FREE'
      ? { maxVideoHeight: 720, maxAudioBitrate: 192 }
      : { maxVideoHeight: null, maxAudioBitrate: null };
  },
}: YoutubeDirectOptions = {}) {
  async function fetchClient(videoId: string, client: InnerTubeClient, signal?: AbortSignal) {
    const clientHeaderId =
      client.clientName === 'IOS' ? '5' : client.clientName === 'ANDROID_VR' ? '28' : '85';
    const res = await fetchImpl('https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': client.userAgent,
        'X-Goog-Api-Format-Version': '2',
        'X-YouTube-Client-Name': clientHeaderId,
        'X-YouTube-Client-Version': client.clientVersion,
      },
      body: JSON.stringify({
        videoId,
        context: {
          client: {
            clientName: client.clientName,
            clientVersion: client.clientVersion,
            hl: 'es',
            gl: 'PE',
            ...client.extra,
          },
          ...(client.clientName === 'TVHTML5_SIMPLY_EMBEDDED_PLAYER'
            ? { thirdParty: { embedUrl: 'https://www.youtube.com/' } }
            : {}),
        },
        contentCheckOk: true,
        racyCheckOk: true,
      }),
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as InnerTubeResponse;
  }

  return {
    name: 'youtube-direct',
    canHandle: (ctx: ResolverContext) =>
      ctx.platform === 'youtube' && Boolean(ctx.url && extractYoutubeId(ctx.url)),

    async resolve(ctx: ResolverContext): Promise<ResolverResult> {
      const videoId = ctx.url ? extractYoutubeId(ctx.url) : null;
      if (!videoId) throw new AppError('INVALID_URL');
      if (ctx.signal?.aborted) throw new AppError('CANCELLED');

      let payload: InnerTubeResponse | null = null;
      for (const client of CLIENTS) {
        try {
          const candidate = await fetchClient(videoId, client, ctx.signal);
          const hasDirect =
            candidate?.streamingData?.formats?.some((f) => typeof f.url === 'string') ||
            candidate?.streamingData?.adaptiveFormats?.some((f) => typeof f.url === 'string');
          if (hasDirect) {
            payload = candidate;
            break;
          }
          if (!payload) payload = candidate;
        } catch (err) {
          if (ctx.signal?.aborted) throw new AppError('CANCELLED', undefined, { cause: err });
        }
      }

      if (!payload) throw new AppError('RESOLVER_DOWN');
      const status = payload.playabilityStatus?.status;
      if (status === 'LOGIN_REQUIRED' || status === 'AGE_CHECK_REQUIRED') {
        throw new AppError('PRIVATE_CONTENT');
      }
      if (status && status !== 'OK' && !payload.streamingData) {
        throw new AppError('NOT_AVAILABLE');
      }

      const { maxVideoHeight, maxAudioBitrate } = getLimits();
      const formats: ResolverFormat[] = [];
      const lockedFormats: LockedResolverFormat[] = [];

      const byHeight = new Map<number, InnerTubeFormat>();
      for (const f of payload.streamingData?.formats ?? []) {
        const mime = mimeBase(f.mimeType);
        if (!f.url || !mime.startsWith('video/mp4') || !f.height) continue;
        try {
          validateDownloadUrl(f.url);
        } catch {
          continue;
        }
        const prev = byHeight.get(f.height);
        if (!prev || (f.bitrate ?? 0) > (prev.bitrate ?? 0)) {
          byHeight.set(f.height, f);
        }
      }

      const sortedHeights = [...byHeight.keys()].sort((a, b) => a - b);
      for (const height of sortedHeights) {
        const f = byHeight.get(height)!;
        if (maxVideoHeight !== null && height > maxVideoHeight) {
          lockedFormats.push({
            id: `yt-v-${height}`,
            mediaType: 'video',
            height,
            bitrate: null,
            quality: `${height}p`,
            sizeBytes: sizeOf(f),
            ext: 'mp4',
          });
          continue;
        }
        formats.push({
          id: `yt-v-${height}`,
          mediaType: 'video',
          height,
          bitrate: null,
          quality: `${height}p`,
          sizeBytes: sizeOf(f),
          mime: 'video/mp4',
          ext: 'mp4',
          hasAudio: true,
          url: f.url!,
          mode: 'direct',
        });
      }

      const audioCandidates = (payload.streamingData?.adaptiveFormats ?? [])
        .filter((f) => {
          if (!f.url || mimeBase(f.mimeType) !== 'audio/mp4') return false;
          try {
            validateDownloadUrl(f.url);
            return true;
          } catch {
            return false;
          }
        })
        .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));

      const bestAudio = audioCandidates[0];
      if (bestAudio?.url) {
        const kbps = Math.min(320, Math.max(128, Math.round((bestAudio.bitrate ?? 128000) / 1000)));
        if (maxAudioBitrate !== null && kbps > maxAudioBitrate) {
          lockedFormats.push({
            id: `yt-a-${kbps}`,
            mediaType: 'audio',
            height: null,
            bitrate: kbps,
            quality: `M4A · ${kbps} kbps`,
            sizeBytes: sizeOf(bestAudio),
            ext: 'm4a',
          });
        } else {
          formats.push({
            id: `yt-a-${kbps}`,
            mediaType: 'audio',
            height: null,
            bitrate: kbps,
            quality: `M4A · ${kbps} kbps`,
            sizeBytes: sizeOf(bestAudio),
            mime: 'audio/mp4',
            ext: 'm4a',
            hasAudio: true,
            url: bestAudio.url,
            mode: 'direct',
          });
        }
      }

      if (formats.length === 0 && lockedFormats.length === 0) {
        throw new AppError('NOT_AVAILABLE');
      }

      const thumbs = payload.videoDetails?.thumbnail?.thumbnails ?? [];
      const bestThumb = thumbs
        .filter((t) => typeof t.url === 'string' && t.url.startsWith('https://'))
        .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url;

      const duration = Number(payload.videoDetails?.lengthSeconds);
      return {
        id: payload.videoDetails?.videoId ?? videoId,
        platform: 'youtube',
        title: payload.videoDetails?.title?.trim() || 'Video de YouTube',
        thumbnail: bestThumb ?? null,
        duration: Number.isFinite(duration) && duration > 0 ? duration : null,
        formats,
        ...(lockedFormats.length > 0 ? { lockedFormats } : {}),
      };
    },
  };
}
