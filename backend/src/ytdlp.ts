import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ApiError, mapYtdlpError } from './errors.ts';
import {
  expandTikTokShortUrl,
  isTikTokUrl,
  resolveTikTokFallback,
} from './tiktokFallback.ts';
import type { BackendConfig, YtdlpInfo } from './types.ts';

/**
 * Ejecuta un proceso SIN shell (los argumentos van como lista: no hay inyección de comandos),
 * con tope de salida y tiempo máximo.
 */
export function runCapture(
  bin: string,
  args: string[],
  { timeoutMs, maxStdout = 20 * 1024 * 1024 }: { timeoutMs: number; maxStdout?: number },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    let out = '';
    let err = '';
    let tooBig = false;
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);

    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.length > maxStdout) {
        tooBig = true;
        child.kill('SIGKILL');
      }
    });
    child.stderr.on('data', (chunk) => {
      if (err.length < 64 * 1024) err += chunk;
    });
    child.on('error', () => {
      clearTimeout(timer);
      reject(new ApiError('RESOLVER_DOWN', 'No se pudo ejecutar el extractor.'));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (signal === 'SIGKILL') return reject(new ApiError(tooBig ? 'RESOLVER_DOWN' : 'TIMEOUT'));
      if (code !== 0) {
        const mapped = mapYtdlpError(err);
        // En producción nunca imprimimos URLs, solo el código y las últimas palabras sanitizadas.
        const safeSnippet = err
          .replace(/https?:\/\/\S+/gi, '[URL]')
          .trim()
          .split('\n')
          .slice(-2)
          .join(' | ')
          .slice(0, 240);
        console.error('[yt-dlp]', mapped.code, safeSnippet);
        return reject(mapped);
      }
      resolve(out);
    });
  });
}

/** Consulta yt-dlp con caché corta y deduplicación de solicitudes simultáneas al mismo enlace. */
export function createInfoProvider(config: BackendConfig) {
  const cache = new Map<string, { at: number; info: YtdlpInfo }>();
  const inflight = new Map<string, Promise<YtdlpInfo>>();
  let active = 0;

  let cookiesPath: string | null = null;
  const rawCookiesB64 = (process.env.YTDLP_COOKIES_BASE64 ?? '').trim();
  if (rawCookiesB64) {
    try {
      const target = join(tmpdir(), 'saveclip-ytdlp-cookies.txt');
      writeFileSync(target, Buffer.from(rawCookiesB64, 'base64'), { mode: 0o600 });
      cookiesPath = target;
    } catch {
      console.warn('[yt-dlp] no se pudieron escribir las cookies desde YTDLP_COOKIES_BASE64');
    }
  }

  async function fetchInfo(url: string): Promise<YtdlpInfo> {
    if (active >= config.maxConcurrentResolves)
      throw new ApiError('RATE_LIMITED', 'El servidor está ocupado. Inténtalo en unos segundos.');
    active += 1;
    try {
      const ytdlpCacheDir = join(tmpdir(), 'saveclip-ytdlp-cache');
      const isYoutube = /(?:youtube\.com|youtu\.be)/i.test(url);
      const isTikTok = isTikTokUrl(url);
      let targetUrl = url;

      if (isTikTok) {
        targetUrl = await expandTikTokShortUrl(url);
        const tikwm =
          (await resolveTikTokFallback(targetUrl)) ??
          (targetUrl !== url ? await resolveTikTokFallback(url) : null);
        if (tikwm) return tikwm;
      }

      const args = [
        '-J',
        '--no-playlist',
        '--no-warnings',
        '--no-config',
        '--skip-download',
        '--no-write-subs',
        '--no-write-auto-subs',
        '--force-ipv4',
        '--cache-dir',
        ytdlpCacheDir,
        '--concurrent-fragments',
        '4',
        ...(isYoutube ? ['--js-runtimes', 'node'] : []),
        ...(cookiesPath
          ? [
              '--cookies',
              cookiesPath,
              ...(isYoutube ? ['--extractor-args', 'youtube:player_skip=configs'] : []),
            ]
          : isYoutube
            ? ['--extractor-args', 'youtube:player_client=android,ios']
            : []),
        '--socket-timeout',
        '8',
        '--',
        targetUrl,
      ];
      try {
        const out = await runCapture(config.ytdlpBin, args, { timeoutMs: config.resolveTimeoutMs });
        return JSON.parse(out) as YtdlpInfo;
      } catch (err) {
        if (isYoutube && cookiesPath && err instanceof ApiError && err.code === 'RESOLVER_DOWN') {
          const fallbackArgs = [
            '-J',
            '--no-playlist',
            '--no-warnings',
            '--no-config',
            '--skip-download',
            '--no-write-subs',
            '--no-write-auto-subs',
            '--force-ipv4',
            '--cache-dir',
            ytdlpCacheDir,
            '--js-runtimes',
            'node',
            '--extractor-args',
            'youtube:player_client=tv_embedded,android_vr',
            '--socket-timeout',
            '8',
            '--',
            targetUrl,
          ];
          try {
            const out = await runCapture(config.ytdlpBin, fallbackArgs, {
              timeoutMs: config.resolveTimeoutMs,
            });
            return JSON.parse(out) as YtdlpInfo;
          } catch {
            throw err;
          }
        }
        if (err instanceof ApiError) throw err;
        throw new ApiError('RESOLVER_DOWN');
      }
    } finally {
      active -= 1;
    }
  }

  const hashUrl = (url: string) => createHash('sha256').update(url).digest('hex');

  return async function getInfo(url: string, now = Date.now()): Promise<YtdlpInfo> {
    const key = hashUrl(url);
    const hit = cache.get(key);
    if (hit && now - hit.at < config.infoCacheSeconds * 1000) return hit.info;
    const pending = inflight.get(key);
    if (pending) return pending;

    const promise = fetchInfo(url)
      .then((info) => {
        cache.set(key, { at: Date.now(), info });
        const oldest = cache.keys().next().value;
        if (cache.size > 100 && oldest !== undefined) cache.delete(oldest);
        return info;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  };
}
