import { hostOf, isSafeMediaUrl, platformOf } from './allowlist.ts';
import type { YtdlpFormat, YtdlpInfo } from './types.ts';

const SHORT_TIKTOK_HOST_RE = /^(?:vm|vt|m)\.tiktok\.com$/i;
const TIKTOK_LOGIN_OR_HOME_RE = /^https:\/\/(?:www\.|m\.)?tiktok\.com\/(?:login|explore|foryou)?\/?(?:\?.*)?$/i;
const TIKTOK_PHOTO_RE = /\/photo\/\d+/i;

const BROWSER_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

export function isTikTokUrl(url: string): boolean {
  return platformOf(hostOf(url)) === 'tiktok';
}

export function isTikTokShortUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return SHORT_TIKTOK_HOST_RE.test(parsed.hostname) || parsed.pathname.startsWith('/t/');
  } catch {
    return false;
  }
}

export function isTikTokLoginOrPhoto(url: string): boolean {
  return TIKTOK_LOGIN_OR_HOME_RE.test(url) || TIKTOK_PHOTO_RE.test(url);
}

/**
 * Expande enlaces cortos de TikTok (vm.tiktok.com, vt.tiktok.com, /t/...) validando
 * cada salto contra la allowlist para evitar SSRF.
 */
export async function expandTikTokShortUrl(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  if (!isTikTokShortUrl(url)) return url;
  let current = url;
  for (let hop = 0; hop < 4; hop += 1) {
    try {
      const res = await fetchImpl(current, {
        method: 'HEAD',
        redirect: 'manual',
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(4000),
      });
      const location = res.headers.get('location');
      if (!location || res.status < 300 || res.status >= 400) break;
      const next = new URL(location, current).toString();
      if (!isSafeMediaUrl(next) || !isTikTokUrl(next)) break;
      current = next;
      if (!isTikTokShortUrl(current)) break;
    } catch {
      break;
    }
  }
  return current;
}

interface TikwmResponse {
  code?: number;
  data?: {
    id?: string | number;
    title?: string;
    cover?: string;
    duration?: number;
    play?: string;
    hdplay?: string;
    size?: number;
    hd_size?: number;
    music?: string;
    music_info?: { play?: string };
    images?: unknown[];
  };
}

function normalizeTikwmUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  const full = trimmed.startsWith('/') ? `https://www.tikwm.com${trimmed}` : trimmed;
  return isSafeMediaUrl(full) ? full : null;
}

/** Convierte una respuesta de TikWM a un objeto YtdlpInfo compatible con buildResolveResponse. */
export function tikwmToYtdlpInfo(payload: TikwmResponse): YtdlpInfo | null {
  if (!payload || payload.code !== 0 || !payload.data) return null;
  const d = payload.data;
  const formats: YtdlpFormat[] = [];

  const hdUrl = normalizeTikwmUrl(d.hdplay);
  if (hdUrl) {
    formats.push({
      format_id: 'tikwm-hd',
      url: hdUrl,
      ext: 'mp4',
      height: 1080,
      width: 1080,
      vcodec: 'h264',
      acodec: 'aac',
      filesize: typeof d.hd_size === 'number' && d.hd_size > 0 ? d.hd_size : undefined,
    });
  }

  const sdUrl = normalizeTikwmUrl(d.play);
  if (sdUrl) {
    formats.push({
      format_id: 'tikwm-sd',
      url: sdUrl,
      ext: 'mp4',
      height: 720,
      width: 720,
      vcodec: 'h264',
      acodec: 'aac',
      filesize: typeof d.size === 'number' && d.size > 0 ? d.size : undefined,
    });
  }

  const musicUrl = normalizeTikwmUrl(d.music) ?? normalizeTikwmUrl(d.music_info?.play);
  if (musicUrl) {
    formats.push({
      format_id: 'tikwm-audio',
      url: musicUrl,
      ext: 'mp3',
      vcodec: 'none',
      acodec: 'mp3',
      abr: 128,
    });
  }

  if (Array.isArray(d.images)) {
    d.images.forEach((img, index) => {
      const imgUrl = normalizeTikwmUrl(img);
      if (imgUrl) {
        formats.push({
          format_id: `tikwm-img-${index + 1}`,
          url: imgUrl,
          ext: 'jpg',
        });
      }
    });
  }

  if (formats.length === 0) return null;

  return {
    id: d.id !== undefined ? String(d.id) : 'tiktok',
    title: typeof d.title === 'string' && d.title.trim() ? d.title.trim() : 'Video de TikTok',
    duration: typeof d.duration === 'number' && d.duration > 0 ? d.duration : undefined,
    thumbnail: normalizeTikwmUrl(d.cover) ?? undefined,
    formats,
  };
}

/**
 * Resuelve enlaces de TikTok (incluidos enlaces cortos vm.tiktok.com y carruseles /photo/)
 * cuando yt-dlp falla desde IPs de datacenter o recibe Unsupported URL.
 */
export async function resolveTikTokFallback(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<YtdlpInfo | null> {
  const body = new URLSearchParams({ url, hd: '1' }).toString();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchImpl('https://www.tikwm.com/api/', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': BROWSER_UA,
        },
        body,
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 429 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 1100));
        continue;
      }
      if (!res.ok) {
        console.warn('[tikwm] HTTP', res.status);
        return null;
      }
      const json = (await res.json()) as TikwmResponse;
      const parsed = tikwmToYtdlpInfo(json);
      if (parsed) return parsed;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 1100));
        continue;
      }
      console.warn('[tikwm] respuesta sin formatos:', json.code ?? 'unknown');
      return null;
    } catch {
      if (attempt === 0) continue;
      return null;
    }
  }
  return null;
}
