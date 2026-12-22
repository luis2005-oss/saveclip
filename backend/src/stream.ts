import { spawn } from 'node:child_process';
import type { ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

import { ApiError } from './errors.ts';
import { isSafeMediaUrl } from './allowlist.ts';
import type { BackendConfig, StreamSelection } from './types.ts';

const HEADER_ALLOW = new Set([
  'user-agent',
  'referer',
  'accept',
  'accept-language',
  'origin',
  'cookie',
]);

/** Cabeceras que yt-dlp indicó para el CDN, filtradas y sin saltos de línea (evita inyección). */
function headerBlock(headers: Record<string, string> = {}) {
  return Object.entries(headers)
    .filter(([k]) => HEADER_ALLOW.has(k.toLowerCase()))
    .map(([k, v]) => `${k}: ${String(v).replace(/[\r\n]+/g, ' ')}\r\n`)
    .join('');
}

/**
 * Argumentos de ffmpeg: une video (+ audio) y lo emite como MP4 fragmentado por stdout.
 * El video se copia sin recodificar. El audio se copia solo si ya es AAC; si es Opus u otro códec
 * (o desconocido) se recodifica a AAC, porque Opus dentro de MP4 no suena en la galería de Android.
 */
export function buildFfmpegArgs(
  { video, audio }: StreamSelection,
  { maxBytes }: { maxBytes: number },
) {
  const args = [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-threads',
    '0',
    '-probesize',
    '524288',
    '-analyzeduration',
    '1000000',
    '-protocol_whitelist',
    'https,tls,tcp',
  ];
  const formats = audio ? [video, audio] : [video];
  for (const f of formats) {
    const headers = headerBlock(f.http_headers);
    args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
    if (headers) args.push('-headers', headers);
    args.push('-i', f.url);
  }
  if (audio) args.push('-map', '0:v:0', '-map', '1:a:0');
  else args.push('-map', '0:v:0', '-map', '0:a?');

  const audioCodec = (audio ?? video).acodec ?? '';
  const audioArgs = /^(mp4a|aac)/i.test(audioCodec)
    ? ['-c:a', 'copy']
    : ['-c:a', 'aac', '-b:a', '192k'];
  args.push(
    '-c:v',
    'copy',
    ...audioArgs,
    '-strict',
    '-2',
    '-fs',
    String(maxBytes),
    '-movflags',
    'frag_keyframe+empty_moov+default_base_moof',
    '-f',
    'mp4',
    'pipe:1',
  );
  return args;
}

export function buildAudioFfmpegArgs(
  audio: StreamSelection['video'],
  { ext, bitrate, maxBytes }: { ext: 'mp3' | 'm4a'; bitrate: number; maxBytes: number },
) {
  if (!['mp3', 'm4a'].includes(ext) || ![128, 192, 320].includes(bitrate)) {
    throw new ApiError('NOT_AVAILABLE');
  }
  const canCopyAudio =
    audio.abr !== undefined &&
    audio.abr <= bitrate &&
    (ext === 'mp3'
      ? audio.ext === 'mp3' && /^mp3/i.test(audio.acodec ?? '')
      : ['m4a', 'mp4'].includes(audio.ext ?? '') && /^(mp4a|aac)/i.test(audio.acodec ?? ''));
  const args = [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-threads',
    '0',
    '-probesize',
    '524288',
    '-analyzeduration',
    '1000000',
    '-protocol_whitelist',
    'https,tls,tcp',
  ];
  const headers = headerBlock(audio.http_headers);
  args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
  if (headers) args.push('-headers', headers);
  args.push(
    '-i',
    audio.url,
    '-map',
    '0:a:0',
    '-vn',
    '-c:a',
    canCopyAudio ? 'copy' : ext === 'mp3' ? 'libmp3lame' : 'aac',
  );
  if (!canCopyAudio) args.push('-b:a', `${bitrate}k`);
  args.push('-fs', String(maxBytes));
  if (ext === 'm4a') {
    args.push('-movflags', 'frag_keyframe+empty_moov+default_base_moof');
  }
  args.push('-f', ext === 'mp3' ? 'mp3' : 'mp4', 'pipe:1');
  return args;
}

function streamFfmpeg(
  res: ServerResponse,
  args: string[],
  {
    config,
    sizeEstimate,
    onFinish,
    mime,
    filename,
  }: {
    config: BackendConfig;
    sizeEstimate: number | null;
    onFinish: () => void;
    mime: string;
    filename: string;
  },
) {
  const ff = spawn(config.ffmpegBin, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
  });
  let started = false;
  let finished = false;
  let stderr = '';
  ff.stderr.on('data', (chunk) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-4096);
  });
  const done = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    onFinish();
  };
  const timer = setTimeout(() => ff.kill('SIGKILL'), config.streamTimeoutMs);

  const fail = (error: ApiError) => {
    if (!started && !res.headersSent) {
      res.writeHead(error.status ?? 502, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(
        JSON.stringify({ error: { code: error.code ?? 'RESOLVER_DOWN', message: error.message } }),
      );
    } else {
      res.destroy();
    }
    done();
  };

  ff.once('error', (error) => {
    if (process.env.NODE_ENV !== 'production')
      console.error('[ffmpeg] no se pudo iniciar:', error.message);
    fail(new ApiError('RESOLVER_DOWN', 'No se pudo ejecutar ffmpeg.'));
  });
  ff.stdout.once('data', (first) => {
    started = true;
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(sizeEstimate ? { 'X-Estimated-Size': String(sizeEstimate) } : {}),
    });
    res.write(first);
    ff.stdout.pipe(res);
  });
  ff.on('close', (code, signal) => {
    if (code !== 0) {
      const detail = stderr
        .replace(/https?:\/\/\S+/gi, '[URL]')
        .replace(/(cookie|authorization|referer):\s*[^\r\n]*/gi, '$1: [redacted]')
        .replace(/[\r\n]+/g, ' ')
        .slice(-500);
      console.error('[ffmpeg] fallo de stream:', {
        code,
        signal,
        detail: detail || undefined,
      });
    }
    if (!started) return fail(new ApiError('RESOLVER_DOWN'));
    if (code !== 0 && !res.writableEnded) res.destroy();
    done();
  });
  res.on('close', () => {
    ff.kill('SIGKILL');
    done();
  });
}

function streamYtdlpStdout(
  res: ServerResponse,
  pageUrl: string,
  formatId: string | undefined,
  {
    config,
    sizeEstimate,
    onFinish,
  }: { config: BackendConfig; sizeEstimate: number | null; onFinish: () => void },
) {
  const selector =
    formatId && !formatId.startsWith('tikwm-') ? formatId : 'b[ext=mp4]/b';
  const args = [
    '--no-playlist',
    '--no-warnings',
    '--no-config',
    '--no-part',
    '--quiet',
    '--force-ipv4',
    '-f',
    selector,
    '-o',
    '-',
    '--',
    pageUrl,
  ];
  streamFfmpeg(
    res,
    args,
    {
      config: { ...config, ffmpegBin: config.ytdlpBin },
      sizeEstimate,
      onFinish,
      mime: 'video/mp4',
      filename: 'video.mp4',
    },
  );
}

async function streamDirectFetch(
  res: ServerResponse,
  video: StreamSelection['video'],
  {
    config,
    sizeEstimate,
    pageUrl,
    onFinish,
  }: {
    config: BackendConfig;
    sizeEstimate: number | null;
    pageUrl?: string;
    onFinish: () => void;
  },
) {
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    onFinish();
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.streamTimeoutMs);
  const onResClose = () => {
    controller.abort();
    clearTimeout(timer);
    done();
  };
  res.on('close', onResClose);

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(video.http_headers ?? {})) {
    if (HEADER_ALLOW.has(k.toLowerCase())) {
      headers[k] = String(v).replace(/[\r\n]+/g, ' ');
    }
  }

  try {
    const upstream = await fetch(video.url, {
      headers,
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!upstream.ok || !upstream.body) {
      console.warn('[stream] direct fetch failed:', upstream.status);
      if (pageUrl && !res.headersSent) {
        clearTimeout(timer);
        res.off('close', onResClose);
        streamYtdlpStdout(res, pageUrl, video.format_id, { config, sizeEstimate, onFinish });
        return;
      }
      throw new ApiError('RESOLVER_DOWN');
    }
    const contentLength = upstream.headers.get('content-length');
    if (contentLength && Number(contentLength) > config.maxFileBytes) {
      throw new ApiError('PAYLOAD_TOO_LARGE');
    }

    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Content-Disposition': 'attachment; filename="video.mp4"',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(contentLength
        ? { 'Content-Length': contentLength, 'X-Estimated-Size': contentLength }
        : sizeEstimate
          ? { 'X-Estimated-Size': String(sizeEstimate) }
          : {}),
    });

    const nodeStream = Readable.fromWeb(upstream.body as unknown as WebReadableStream<Uint8Array>);
    let transferred = 0;
    nodeStream.on('data', (chunk: Buffer) => {
      transferred += chunk.length;
      if (transferred > config.maxFileBytes) {
        controller.abort();
        nodeStream.destroy();
        if (!res.writableEnded) res.destroy();
      }
    });
    nodeStream.on('error', () => {
      clearTimeout(timer);
      if (!res.writableEnded) res.destroy();
      done();
    });
    nodeStream.on('end', () => {
      clearTimeout(timer);
      done();
    });
    nodeStream.pipe(res);
  } catch (error) {
    clearTimeout(timer);
    if (!res.headersSent) {
      const apiErr = error instanceof ApiError ? error : new ApiError('RESOLVER_DOWN');
      res.writeHead(apiErr.status ?? 502, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ error: { code: apiErr.code, message: apiErr.message } }));
    } else if (!res.writableEnded) {
      res.destroy();
    }
    done();
  }
}

/**
 * Envía la respuesta en streaming. No se escribe nada en disco. Espera el primer fragmento antes de
 * responder 200, para poder devolver un error JSON si ffmpeg falla al arrancar.
 */
export function streamMerged(
  res: ServerResponse,
  selection: StreamSelection,
  {
    config,
    sizeEstimate,
    pageUrl,
    onFinish,
  }: {
    config: BackendConfig;
    sizeEstimate: number | null;
    pageUrl?: string;
    onFinish: () => void;
  },
) {
  const formats = selection.audio ? [selection.video, selection.audio] : [selection.video];
  for (const f of formats) {
    if (!isSafeMediaUrl(f.url)) {
      onFinish();
      throw new ApiError('RESOLVER_DOWN');
    }
  }
  if (!selection.audio && (selection.video.ext ?? 'mp4').toLowerCase() === 'mp4') {
    void streamDirectFetch(res, selection.video, { config, sizeEstimate, pageUrl, onFinish });
    return;
  }
  streamFfmpeg(res, buildFfmpegArgs(selection, { maxBytes: config.maxFileBytes }), {
    config,
    sizeEstimate,
    onFinish,
    mime: 'video/mp4',
    filename: 'video.mp4',
  });
}

export function streamAudio(
  res: ServerResponse,
  audio: StreamSelection['video'],
  {
    config,
    sizeEstimate,
    ext,
    bitrate,
    onFinish,
  }: {
    config: BackendConfig;
    sizeEstimate: number | null;
    ext: 'mp3' | 'm4a';
    bitrate: number;
    onFinish: () => void;
  },
) {
  if (!isSafeMediaUrl(audio.url)) {
    onFinish();
    throw new ApiError('RESOLVER_DOWN');
  }
  streamFfmpeg(
    res,
    buildAudioFfmpegArgs(audio, { ext, bitrate, maxBytes: config.maxFileBytes }),
    {
      config,
      sizeEstimate,
      onFinish,
      mime: ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4',
      filename: `audio.${ext}`,
    },
  );
}
