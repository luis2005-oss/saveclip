import { ApiError } from './errors.ts';
import { hostMatches, hostOf, isSafeMediaUrl, platformOf } from './allowlist.ts';
import { signToken } from './token.ts';
import type {
  BackendConfig,
  LockedResolveFormat,
  ResolveFormat,
  StreamSelection,
  YtdlpFormat,
  YtdlpInfo,
} from './types.ts';

/**
 * Convierte el JSON de yt-dlp (`-J`) en el contrato de la app: una entrada por calidad
 * (360p, 480p, 720p, 1080p, 2K, 4K...), solo las que el video realmente tiene.
 *
 * Por qué hay dos modos:
 *  - 'direct': el teléfono descarga del CDN. Solo si es un archivo con audio y el CDN no ata el
 *    enlace a la IP del servidor (lista DIRECT_HOSTS).
 *  - 'proxy': el backend une audio+video con ffmpeg y lo entrega en streaming. Es lo normal en
 *    YouTube (≥720p llega separado) y en TikTok (exige cabeceras). Cuesta ancho de banda del servidor.
 */
const STANDARD = [144, 240, 360, 480, 720, 1080, 1440, 2160, 4320];
const AVAILABLE_VIDEO_HEIGHTS = new Set(STANDARD);
const MIME: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  '3gp': 'video/3gpp',
  mov: 'video/quicktime',
};
const AUDIO_BITRATES = [128, 192, 320] as const;
const AUDIO_OUTPUTS = [
  { ext: 'mp3', mime: 'audio/mpeg' },
  { ext: 'm4a', mime: 'audio/mp4' },
] as const;

export const snapHeight = (h: number) =>
  STANDARD.find((s) => Math.abs(s - h) / s <= 0.22) ?? h;

function formatHeight(f: YtdlpFormat): number {
  const w = f.width ?? 0;
  const h = f.height ?? 0;
  if (w > 0 && h > 0) return snapHeight(Math.min(w, h));
  if (h > 0) return snapHeight(h);
  if (f.vcodec && f.vcodec !== 'none') {
    const note = `${f.format_id ?? ''} ${f.format_note ?? ''}`.toLowerCase();
    if (/\bhd\b|high/.test(note)) return 720;
    if (/\bsd\b|low|medium/.test(note)) return 360;
    return 480;
  }
  return 0;
}

const usable = (f: YtdlpFormat): f is YtdlpFormat & { url: string } =>
  Boolean(f.url) &&
  /^https?$/i.test(f.protocol ?? 'https') &&
  !f.has_drm &&
  f.ext !== 'mhtml' &&
  f.format_note !== 'storyboard';

// yt-dlp usa 'none' cuando el códec NO existe y null/undefined cuando no lo sabe (Facebook, Instagram...).
// Un formato con códec desconocido y altura es un archivo progresivo: se asume que trae audio.
const hasVideo = (f: YtdlpFormat) => f.vcodec !== 'none' && formatHeight(f) > 0;
const hasAudio = (f: YtdlpFormat) => f.acodec !== 'none';
const hasAudioCodec = (f: YtdlpFormat) => Boolean(f.acodec && f.acodec !== 'none');
const isAudioOnly = (f: YtdlpFormat) =>
  f.vcodec === 'none' && Boolean(f.acodec) && f.acodec !== 'none';

const videoRank = (f: YtdlpFormat) =>
  /^(avc1|h264)/i.test(f.vcodec ?? '')
    ? 0
    : /^vp0?9/i.test(f.vcodec ?? '')
      ? 1
      : /^av0?1/i.test(f.vcodec ?? '')
        ? 2
        : 3;
// Pista original primero (evita audios doblados), luego AAC (se copia sin recodificar).
const audioRank = (f: YtdlpFormat) =>
  (/original|default/i.test(f.format_note ?? '') ? 0 : 2) + (/^mp4a/i.test(f.acodec ?? '') ? 0 : 1);
const bitrate = (f: YtdlpFormat) => f.tbr ?? f.vbr ?? f.abr ?? 0;
const sizeOf = (f: YtdlpFormat, duration?: number) =>
  f.filesize ??
  f.filesize_approx ??
  (f.tbr && duration ? Math.round(((f.tbr * 1000) / 8) * duration) : null);

/** Mejor opción para una altura: archivo con audio, o video + mejor audio por separado. */
export function selectStreams(info: YtdlpInfo, height: number): StreamSelection | null {
  const formats = (info.formats ?? []).filter(usable);
  const atHeight = formats.filter((f) => hasVideo(f) && formatHeight(f) === height);
  if (atHeight.length === 0) return null;

  const byVideo = (a, b) => videoRank(a) - videoRank(b) || bitrate(b) - bitrate(a);
  const progressive = atHeight.filter(hasAudio).sort(byVideo);
  const videoOnly = atHeight.filter((f) => !hasAudio(f)).sort(byVideo);
  const audios = formats
    .filter(isAudioOnly)
    .sort((a, b) => audioRank(a) - audioRank(b) || bitrate(b) - bitrate(a));

  const progressiveWithAudio = progressive[0];
  const bestVideo = videoOnly[0];
  const bestAudio = audios[0];
  if (
    progressiveWithAudio &&
    bestVideo &&
    bestAudio &&
    progressiveWithAudio.vbr !== undefined &&
    progressiveWithAudio.abr !== undefined &&
    bestVideo.vbr !== undefined &&
    bestAudio.abr !== undefined &&
    progressiveWithAudio.vbr >= bestVideo.vbr &&
    progressiveWithAudio.abr >= bestAudio.abr &&
    videoRank(progressiveWithAudio) <= videoRank(bestVideo) &&
    audioRank(progressiveWithAudio) <= audioRank(bestAudio)
  ) {
    return { video: progressiveWithAudio, audio: null, progressive: true };
  }

  if (videoOnly[0] && audios[0])
    return { video: videoOnly[0], audio: audios[0], progressive: false };
  if (progressive[0]) return { video: progressive[0], audio: null, progressive: true };
  if (videoOnly[0]) return { video: videoOnly[0], audio: null, progressive: false }; // sin audio disponible
  return null;
}

export function availableHeights(info: YtdlpInfo): number[] {
  const set = new Set<number>(
    (info.formats ?? [])
      .filter(usable)
      .filter(hasVideo)
      .map((f) => formatHeight(f)),
  );
  return [...set].filter((height) => AVAILABLE_VIDEO_HEIGHTS.has(height)).sort((a, b) => b - a);
}

/** Mejor pista con audio; si solo hay formatos progresivos, ffmpeg extrae su pista de audio. */
export function selectAudioStream(info: YtdlpInfo): (YtdlpFormat & { url: string }) | null {
  return (
    (info.formats ?? [])
      .filter(usable)
      .filter(hasAudioCodec)
      .sort((a, b) => audioRank(a) - audioRank(b) || bitrate(b) - bitrate(a))[0] ?? null
  );
}

const qualityName = (h: number) =>
  h >= 4320 ? '8K' : h >= 2160 ? '4K' : h >= 1440 ? '2K' : `${h}p`;

/** Construye la respuesta de /resolve. */
export function buildResolveResponse(
  info: YtdlpInfo,
  {
    pageUrl,
    config,
    userId,
    deviceId,
    maxVideoHeight = null,
    maxAudioBitrate = null,
    now = Date.now(),
  }: {
    pageUrl: string;
    config: BackendConfig;
    userId: string;
    deviceId: string;
    maxVideoHeight?: number | null;
    maxAudioBitrate?: number | null;
    now?: number;
  },
) {
  const all = info.formats ?? [];
  if (all.length > 0 && all.every((f) => f.has_drm)) throw new ApiError('DRM_PROTECTED');

  const heights = availableHeights(info);
  const platform = platformOf(hostOf(pageUrl)) ?? 'youtube';

  const formats: Omit<ResolveFormat, 'quality'>[] = [];
  const lockedFormats: Omit<LockedResolveFormat, 'quality'>[] = [];
  for (const height of heights) {
    const sel = selectStreams(info, height);
    if (!sel) continue;
    const host = hostOf(sel.video.url);
    const direct =
      sel.progressive &&
      !sel.video.http_headers?.Cookie &&
      hostMatches(host, config.directHosts) &&
      isSafeMediaUrl(sel.video.url);

    const streams = sel.audio ? [sel.video, sel.audio] : [sel.video];
    const size = streams.reduce((sum, f) => sum + (sizeOf(f, info.duration) ?? 0), 0) || null;
    if (maxVideoHeight !== null && height > maxVideoHeight) {
      lockedFormats.push({ id: `h${height}`, mediaType: 'video', height, sizeBytes: size });
      continue;
    }
    if (direct) {
      const ext = sel.video.ext ?? 'mp4';
      formats.push({
        id: `h${height}`,
        mediaType: 'video',
        height,
        sizeBytes: size,
        mime: MIME[ext] ?? 'video/mp4',
        ext,
        hasAudio: true,
        url: sel.video.url,
        mode: 'direct',
      });
    } else {
      const token = signToken(
        { u: pageUrl, uid: userId, did: deviceId, p: platform, h: height },
        config.appSecret,
        config.tokenTtlSeconds,
        now,
      );
      formats.push({
        id: `h${height}`,
        mediaType: 'video',
        height,
        sizeBytes: size,
        mime: 'video/mp4',
        ext: 'mp4',
        hasAudio: Boolean(sel.audio) || sel.progressive,
        url: `${config.publicUrl}/download?t=${token}`,
        mode: 'proxy',
      });
    }
  }
  const audioStream = selectAudioStream(info);
  if (audioStream) {
    for (const output of AUDIO_OUTPUTS) {
      for (const audioBitrate of AUDIO_BITRATES) {
        const sizeBytes = info.duration
          ? Math.round((audioBitrate * 1000 * info.duration) / 8)
          : null;
        if (maxAudioBitrate !== null && audioBitrate > maxAudioBitrate) {
          lockedFormats.push({
            id: `audio-${output.ext}-${audioBitrate}`,
            mediaType: 'audio',
            height: null,
            bitrate: audioBitrate,
            sizeBytes,
            ext: output.ext,
          });
          continue;
        }
        const token = signToken(
          {
            u: pageUrl,
            uid: userId,
            did: deviceId,
            p: platform,
            mediaType: 'audio',
            ext: output.ext,
            bitrate: audioBitrate,
          },
          config.appSecret,
          config.tokenTtlSeconds,
          now,
        );
        formats.push({
          id: `audio-${output.ext}-${audioBitrate}`,
          mediaType: 'audio',
          height: null,
          bitrate: audioBitrate,
          sizeBytes,
          mime: output.mime,
          ext: output.ext,
          hasAudio: true,
          url: `${config.publicUrl}/download?t=${token}`,
          mode: 'proxy',
        });
      }
    }
  }

  // Imágenes (carruseles/fotos de TikTok/Instagram o portada del video)
  const imageExtMime: Record<string, { ext: string; mime: string }> = {
    jpg: { ext: 'jpg', mime: 'image/jpeg' },
    jpeg: { ext: 'jpg', mime: 'image/jpeg' },
    png: { ext: 'png', mime: 'image/png' },
    webp: { ext: 'webp', mime: 'image/webp' },
  };
  const seenImageUrls = new Set<string>();
  let imageIndex = 1;

  for (const f of (info.formats ?? []).filter(usable)) {
    const extKey = (f.ext ?? '').toLowerCase();
    const mapped = imageExtMime[extKey];
    if (mapped && f.vcodec === 'none' && f.acodec === 'none' && isSafeMediaUrl(f.url) && !seenImageUrls.has(f.url)) {
      seenImageUrls.add(f.url);
      formats.push({
        id: `image-${imageIndex}`,
        mediaType: 'image',
        height: f.height ?? null,
        sizeBytes: sizeOf(f, info.duration),
        mime: mapped.mime,
        ext: mapped.ext,
        hasAudio: false,
        url: f.url,
        mode: 'direct',
      });
      imageIndex += 1;
    }
  }

  for (const entry of info.entries ?? []) {
    const extKey = (entry.ext ?? '').toLowerCase();
    const mapped = imageExtMime[extKey];
    if (mapped && entry.url && isSafeMediaUrl(entry.url) && !seenImageUrls.has(entry.url)) {
      seenImageUrls.add(entry.url);
      formats.push({
        id: `image-${imageIndex}`,
        mediaType: 'image',
        height: null,
        sizeBytes: null,
        mime: mapped.mime,
        ext: mapped.ext,
        hasAudio: false,
        url: entry.url,
        mode: 'direct',
      });
      imageIndex += 1;
    }
  }

  if (imageIndex === 1 && typeof info.thumbnail === 'string' && isSafeMediaUrl(info.thumbnail)) {
    formats.push({
      id: 'image-cover',
      mediaType: 'image',
      height: null,
      sizeBytes: null,
      mime: 'image/jpeg',
      ext: 'jpg',
      hasAudio: false,
      url: info.thumbnail,
      mode: 'direct',
    });
  }

  if (formats.length === 0 && lockedFormats.length === 0) throw new ApiError('NOT_AVAILABLE');

  const thumb =
    typeof info.thumbnail === 'string' && /^https:\/\//i.test(info.thumbnail)
      ? info.thumbnail
      : null;
  return {
    id: String(info.id ?? 'video').slice(0, 120),
    platform,
    title: String(info.title ?? 'Video').slice(0, 300),
    thumbnail: thumb,
    duration: Number.isFinite(info.duration) ? info.duration : null,
    formats: formats.map((f, idx) => ({
      ...f,
      quality:
        f.mediaType === 'audio'
          ? `${f.ext.toUpperCase()} · ${f.bitrate} kbps`
          : f.mediaType === 'image'
            ? f.id === 'image-cover'
              ? 'Portada JPG'
              : `Imagen ${idx + 1}`
            : qualityName(f.height!),
    })),
    lockedFormats: lockedFormats.map((f) => ({
      ...f,
      quality:
        f.mediaType === 'audio'
          ? `${f.ext!.toUpperCase()} · ${f.bitrate} kbps`
          : f.mediaType === 'image'
            ? 'Imagen'
            : qualityName(f.height!),
    })),
  };
}
