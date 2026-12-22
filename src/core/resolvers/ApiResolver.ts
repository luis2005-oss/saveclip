import { env } from '../config/env';
import { AppError } from '../api/errors';
import { createHttpClient } from '../api/httpClient';
import { parseResolveResult } from '../security/schemas';
import { parseUrl, validateDownloadUrl } from '../security/validateUrl';
import { getDeviceAuthorization } from '../api/deviceIdentity';
import { useSessionStore } from '@/features/auth/session.store';
import type { ResolverContext, ResolverResult } from './ResolverChain';

/** Hosts a los que se permite http:// (solo desarrollo, para tu backend en la red local). */
export function devHttpHosts() {
  if (!__DEV__) return [];
  const parsed = parseUrl(env.resolverUrl, { allowHttp: true, allowHosts: [hostOf(env.resolverUrl)] });
  return parsed ? [parsed.host] : [];
}

const hostOf = (url: string) => /^https?:\/\/([^/:?#]+)/i.exec(url)?.[1]?.toLowerCase() ?? '';

const DEFAULT_CACHE_TTL_MS = 180_000; // 3 minutos
const MAX_CACHE_ENTRIES = 30;

type ApiResolverOptions = {
  baseURL?: string;
  client?: ReturnType<typeof createHttpClient>;
  getAuthorization?: () => Promise<Record<string, string>>;
  cacheTtlMs?: number;
};

/**
 * Resolver que consulta TU backend (yt-dlp + ffmpeg) con caché corta por URL,
 * deduplicación de peticiones simultáneas y soporte de cancelación (AbortSignal).
 */
export function createApiResolver({
  baseURL = env.resolverUrl,
  client,
  getAuthorization,
  cacheTtlMs = DEFAULT_CACHE_TTL_MS,
}: ApiResolverOptions = {}) {
  const http = client ?? createHttpClient(baseURL);
  const resolverHost = hostOf(baseURL);
  const authorize =
    getAuthorization ??
    (async () => {
      const accessToken = useSessionStore.getState().accessToken;
      if (accessToken) return { Authorization: `Bearer ${accessToken}` };
      return getDeviceAuthorization(baseURL);
    });
  const cache = new Map<string, { at: number; result: ResolverResult }>();
  const inflight = new Map<string, Promise<ResolverResult>>();

  async function fetchAndParse(url: string, signal?: AbortSignal): Promise<ResolverResult> {
    if (signal?.aborted) throw new AppError('CANCELLED');
    const headers = await authorize();
    if (signal?.aborted) throw new AppError('CANCELLED');

    let data: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await http.post('/resolve', { url }, { headers, signal });
        data = response.data;
        break;
      } catch (error) {
        const appError = error instanceof AppError ? error : null;
        const retryable =
          attempt === 0 &&
          !signal?.aborted &&
          (appError?.code === 'TIMEOUT' || appError?.code === 'RESOLVER_DOWN');
        if (!retryable) throw error;
        await new Promise((r) => setTimeout(r, 800));
      }
    }

    const result = parseResolveResult(data);

    const allowHttpHosts = devHttpHosts();
    const formats = result.formats.filter((format) => {
      try {
        const parsed = validateDownloadUrl(format.url, { allowHttpHosts });
        return format.mode !== 'proxy' || parsed.host === resolverHost;
      } catch {
        return false;
      }
    });
    if (formats.length === 0 && (result.lockedFormats?.length ?? 0) === 0) {
      throw new AppError('INVALID_RESPONSE');
    }
    return { ...result, formats };
  }

  return {
    name: 'api',
    canHandle: (ctx: ResolverContext) => Boolean(baseURL) && Boolean(ctx?.url),

    async resolve(ctx: ResolverContext): Promise<ResolverResult> {
      const url = ctx.url;
      if (!url) throw new AppError('INVALID_URL');
      if (ctx.signal?.aborted) throw new AppError('CANCELLED');

      const now = Date.now();
      const cached = cache.get(url);
      if (cached && now - cached.at < cacheTtlMs) {
        return cached.result;
      }

      const pending = inflight.get(url);
      if (pending) {
        if (!ctx.signal) return pending;
        return new Promise<ResolverResult>((resolve, reject) => {
          const onAbort = () => reject(new AppError('CANCELLED'));
          if (ctx.signal?.aborted) return onAbort();
          ctx.signal?.addEventListener('abort', onAbort, { once: true });
          pending.then(
            (res) => {
              ctx.signal?.removeEventListener('abort', onAbort);
              resolve(res);
            },
            (err) => {
              ctx.signal?.removeEventListener('abort', onAbort);
              reject(err);
            },
          );
        });
      }

      const promise = fetchAndParse(url, ctx.signal)
        .then((result) => {
          cache.set(url, { at: Date.now(), result });
          if (cache.size > MAX_CACHE_ENTRIES) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
          }
          return result;
        })
        .finally(() => {
          if (inflight.get(url) === promise) inflight.delete(url);
        });

      inflight.set(url, promise);
      return promise;
    },
  };
}
