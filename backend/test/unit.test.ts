import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isSafeMediaUrl, validatePageUrl } from '../src/allowlist.ts';
import { mapYtdlpError } from '../src/errors.ts';
import { buildAudioFfmpegArgs, buildFfmpegArgs } from '../src/stream.ts';
import { buildResolveResponse, selectAudioStream, selectStreams } from '../src/formats.ts';
import { signToken, verifyToken } from '../src/token.ts';

test('allowlist: acepta las 4 plataformas y normaliza', () => {
  assert.equal(validatePageUrl('https://youtu.be/abc123#t=1').platform, 'youtube');
  assert.equal(validatePageUrl('https://www.tiktok.com/@a/video/1').platform, 'tiktok');
  assert.equal(validatePageUrl('https://fb.watch/xyz/').platform, 'facebook');
  assert.equal(validatePageUrl('https://www.instagram.com/reel/abc/').platform, 'instagram');
  assert.ok(!validatePageUrl('https://youtu.be/abc123#t=1').url.includes('#'));
});

test('allowlist: rechaza SSRF y trucos de URL', () => {
  const bad = [
    'http://youtube.com/watch?v=1',
    'https://youtube.com.evil.io/watch',
    'https://user@youtube.com/',
    'https://127.0.0.1/',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/',
    'https://youtube.com:8443/x',
    'https://localhost/',
    'file:///etc/passwd',
    'https://youtube.com/\nHost: evil',
    '',
    'x'.repeat(3000),
  ];
  for (const url of bad) assert.throws(() => validatePageUrl(url), (e) => ['INVALID_URL', 'UNSUPPORTED_PLATFORM'].includes(e.code), url);
  assert.throws(() => validatePageUrl('https://example.com/x'), (e) => e.code === 'UNSUPPORTED_PLATFORM');
});

test('isSafeMediaUrl: solo https públicos', () => {
  assert.ok(isSafeMediaUrl('https://rr1---sn-x.googlevideo.com/v'));
  for (const u of ['http://a.com/x', 'https://10.0.0.1/x', 'https://a.local/x', 'file:///x', 'https://u:p@a.com/x']) assert.ok(!isSafeMediaUrl(u), u);
});

test('token: firma, vence y detecta manipulación', () => {
  const claims = {
    u: 'x',
    uid: 'e0d1b3d4-98de-48a5-b44d-7c09690bb23c',
    did: 'f77e1b31-94cc-4ff7-b50d-8fe03076aa1a',
    p: 'youtube',
    h: 720,
  };
  const t = signToken(claims, 'secret', 60, 1_000_000);
  assert.deepEqual(
    { ...verifyToken(t, 'secret', 1_000_000) },
    { ...claims, exp: 1_060 } /* exp va en segundos */,
  );
  assert.throws(() => verifyToken(t, 'otro-secreto', 1_000_000), (e) => e.code === 'INVALID_TOKEN');
  assert.throws(() => verifyToken(t, 'secret', 1_000_000 + 61_000), (e) => e.code === 'INVALID_TOKEN');
  const [body, sig] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ u: 'evil', h: 720, exp: 9e9 })).toString('base64url');
  assert.throws(() => verifyToken(`${forged}.${sig}`, 'secret', 1_000_000), (e) => e.code === 'INVALID_TOKEN');
  assert.throws(() => verifyToken('basura', 'secret'), (e) => e.code === 'INVALID_TOKEN');
  assert.ok(body);
});

test('errores de yt-dlp se clasifican bien', () => {
  assert.equal(mapYtdlpError("Sign in to confirm you're not a bot").code, 'RESOLVER_DOWN');
  assert.equal(mapYtdlpError('Private video. Sign in if you...').code, 'PRIVATE_CONTENT');
  assert.equal(mapYtdlpError('Video unavailable').code, 'NOT_AVAILABLE');
  assert.equal(mapYtdlpError('HTTP Error 429: Too Many Requests').code, 'RATE_LIMITED');
  assert.equal(mapYtdlpError('This video is DRM protected').code, 'DRM_PROTECTED');
  assert.equal(mapYtdlpError('algo raro').code, 'RESOLVER_DOWN');
});

test('formats: usa una pista progresiva solo cuando conserva bitrate y códecs preferidos', () => {
  const info = {
    formats: [
      {
        url: 'https://cdn.example/progressive',
        protocol: 'https',
        vcodec: 'avc1',
        acodec: 'mp4a',
        format_note: 'original',
        height: 720,
        vbr: 4000,
        abr: 192,
      },
      {
        url: 'https://cdn.example/video',
        protocol: 'https',
        vcodec: 'avc1',
        acodec: 'none',
        height: 720,
        vbr: 4000,
      },
      {
        url: 'https://cdn.example/audio',
        protocol: 'https',
        vcodec: 'none',
        acodec: 'mp4a',
        format_note: 'original',
        abr: 192,
      },
    ],
  };

  const selection = selectStreams(info, 720);
  assert.equal(selection?.video.url, 'https://cdn.example/progressive');
  assert.equal(selection?.audio, null);
  assert.equal(selection?.progressive, true);

  info.formats[0]!.vbr = 3900;
  const maxQualitySelection = selectStreams(info, 720);
  assert.equal(maxQualitySelection?.video.url, 'https://cdn.example/video');
  assert.equal(maxQualitySelection?.audio?.url, 'https://cdn.example/audio');
});

test('formats: detecta calidades en videos verticales (Reels) y formatos sd/hd de Facebook sin altura', () => {
  const info = {
    formats: [
      {
        format_id: 'hd',
        url: 'https://video.fbcdn.net/reel-hd.mp4',
        protocol: 'https',
        ext: 'mp4',
        vcodec: 'avc1',
        acodec: 'mp4a',
        width: 720,
        height: 1280,
      },
      {
        format_id: 'sd',
        url: 'https://video.fbcdn.net/reel-sd.mp4',
        protocol: 'https',
        ext: 'mp4',
        vcodec: 'avc1',
        acodec: 'mp4a',
      },
    ],
  };

  assert.equal(selectStreams(info, 720)?.video.format_id, 'hd');
  assert.equal(selectStreams(info, 360)?.video.format_id, 'sd');
});

test('ffmpeg: restringe protocolos, limita tamaño y filtra cabeceras', () => {
  const args = buildFfmpegArgs(
    {
      video: { url: 'https://a.googlevideo.com/v', http_headers: { Referer: 'https://x', 'X-Evil': 'no', Cookie: 'a=1\r\nInjected: 1' } },
      audio: { url: 'https://a.googlevideo.com/a' },
    },
    { maxBytes: 1000 },
  );
  assert.equal(args[args.indexOf('-protocol_whitelist') + 1], 'https,tls,tcp');
  assert.equal(args[args.indexOf('-fs') + 1], '1000');
  const headers = args[args.indexOf('-headers') + 1];
  assert.ok(headers.includes('Referer: https://x'));
  assert.ok(!headers.includes('X-Evil'));
  assert.ok(!/\r\nInjected/.test(headers));
  assert.deepEqual(args.filter((a) => a === '-i').length, 2);
});

test('audio: resuelve opciones MP3/M4A con tres bitrates desde una pista disponible', () => {
  const info = {
    id: 'abc123',
    title: 'Example',
    duration: 60,
    formats: [
      {
        url: 'https://cdn.example/audio',
        protocol: 'https',
        vcodec: 'none',
        acodec: 'opus',
        abr: 160,
      },
      {
        url: 'https://cdn.example/video',
        protocol: 'https',
        vcodec: 'avc1',
        acodec: 'none',
        height: 720,
      },
    ],
  };
  const config = {
    port: 8787,
    host: '0.0.0.0',
    appSecret: 'secret',
    ytdlpBin: 'yt-dlp',
    ffmpegBin: 'ffmpeg',
    resolveTimeoutMs: 1000,
    streamTimeoutMs: 1000,
    maxFileBytes: 2_000_000_000,
    maxConcurrentStreams: 2,
    maxConcurrentResolves: 2,
    ratePerMinute: 60,
    clientIpHeader: '',
    freeMaxVideoHeight: 480,
    freeMaxAudioBitrate: 192,
    extractorVersion: 'test',
    tokenTtlSeconds: 900,
    infoCacheSeconds: 60,
    publicUrl: 'https://saveclip.example',
    directHosts: [],
    tiktokClientKey: '',
    tiktokClientSecret: '',
    tiktokRedirectUri: '',
    tiktokPortabilityScope: 'portability.postsandprofile.ongoing',
  };
  const result = buildResolveResponse(info, {
    pageUrl: 'https://www.youtube.com/watch?v=abc123',
    config,
    userId: 'e0d1b3d4-98de-48a5-b44d-7c09690bb23c',
    deviceId: 'f77e1b31-94cc-4ff7-b50d-8fe03076aa1a',
    now: 1_000_000,
  });
  const audioFormats = result.formats.filter((format) => format.mediaType === 'audio');

  assert.equal(selectAudioStream(info)?.url, 'https://cdn.example/audio');
  assert.deepEqual(
    audioFormats.map((format) => format.id),
    [
      'audio-mp3-128',
      'audio-mp3-192',
      'audio-mp3-320',
      'audio-m4a-128',
      'audio-m4a-192',
      'audio-m4a-320',
    ],
  );
  const audioToken = new URL(audioFormats[0]!.url).searchParams.get('t');
  assert.deepEqual(
    (({ mediaType, ext, bitrate }) => ({ mediaType, ext, bitrate }))(
      verifyToken(audioToken, 'secret', 1_000_000),
    ),
    { mediaType: 'audio', ext: 'mp3', bitrate: 128 },
  );
});

test('ffmpeg: codifica audio al formato y bitrate solicitados', () => {
  const args = buildAudioFfmpegArgs(
    {
      url: 'https://cdn.example/audio',
      http_headers: { Referer: 'https://platform.example', 'X-Evil': 'ignored' },
    },
    { ext: 'mp3', bitrate: 320, maxBytes: 1000 },
  );

  assert.equal(args[args.indexOf('-protocol_whitelist') + 1], 'https,tls,tcp');
  assert.equal(args[args.indexOf('-c:a') + 1], 'libmp3lame');
  assert.equal(args[args.indexOf('-b:a') + 1], '320k');
  assert.equal(args[args.indexOf('-fs') + 1], '1000');
  assert.ok(!args.some((arg) => arg.includes('X-Evil')));
  assert.equal(args[args.length - 2], 'mp3');
});

test('ffmpeg: genera M4A AAC con bitrate y contenedor fragmentado', () => {
  const args = buildAudioFfmpegArgs(
    { url: 'https://cdn.example/audio' },
    { ext: 'm4a', bitrate: 192, maxBytes: 1000 },
  );

  assert.equal(args[args.indexOf('-c:a') + 1], 'aac');
  assert.equal(args[args.indexOf('-b:a') + 1], '192k');
  assert.ok(args.includes('frag_keyframe+empty_moov+default_base_moof'));
  assert.equal(args[args.length - 2], 'mp4');
});

test('ffmpeg: copia audio AAC compatible sin recodificarlo', () => {
  const args = buildAudioFfmpegArgs(
    {
      url: 'https://cdn.example/audio',
      ext: 'm4a',
      acodec: 'mp4a.40.2',
      abr: 160,
    },
    { ext: 'm4a', bitrate: 192, maxBytes: 1000 },
  );

  assert.equal(args[args.indexOf('-c:a') + 1], 'copy');
  assert.ok(!args.includes('-b:a'));
});

test('ffmpeg: recodifica el audio cuando supera el bitrate solicitado', () => {
  const args = buildAudioFfmpegArgs(
    {
      url: 'https://cdn.example/audio',
      ext: 'm4a',
      acodec: 'mp4a.40.2',
      abr: 320,
    },
    { ext: 'm4a', bitrate: 192, maxBytes: 1000 },
  );

  assert.equal(args[args.indexOf('-c:a') + 1], 'aac');
  assert.equal(args[args.indexOf('-b:a') + 1], '192k');
});
