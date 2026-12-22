import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { SpawnOptions } from 'node:child_process';

import { loadConfig } from '../src/config.ts';
import { hashPassword } from '../src/password.ts';
import { signTikTokDownloadGrant } from '../src/tiktok.ts';
import { MemoryPersistence } from './memory-persistence.ts';

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const ytdlp = join(fixtures, 'fake-ytdlp.mjs');
const ffmpeg = join(fixtures, 'fake-ffmpeg.mjs');
const testSecret = 'test-secret-test-secret-test-secret-1234';
chmodSync(ytdlp, 0o755);
chmodSync(ffmpeg, 0o755);

if (process.platform === 'win32') {
  const originalSpawn = childProcess.spawn;
  childProcess.spawn = ((command: string, args: readonly string[] = [], options?: SpawnOptions) => {
    if (command.toLowerCase().endsWith('.mjs')) {
      return originalSpawn(process.execPath, [command, ...args], options);
    }
    return originalSpawn(command, [...args], options);
  }) as typeof childProcess.spawn;
  syncBuiltinESMExports();
}

const { createApp } = await import('../src/server.ts');

const logFile = join(mkdtempSync(join(tmpdir(), 'saveclip-')), 'ffmpeg.log');
process.env.FAKE_FFMPEG_LOG = logFile;

let server;
let base;
let store;
let installationId;
let authorization;
const servers = [];

async function start(overrides = {}) {
  const config = {
    ...loadConfig({
      APP_SECRET: testSecret,
      YTDLP_BIN: ytdlp,
      FFMPEG_BIN: ffmpeg,
      RATE_PER_MINUTE: '1000',
      RESOLVE_TIMEOUT_MS: '1500',
    }),
    ...overrides,
  };
  store = new MemoryPersistence();
  server = createApp(config, store);
  servers.push(server);
  await new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      config.publicUrl = base; // el servidor usa este objeto por referencia
      resolve(config);
    }),
  );
  installationId = 'c0a80123-4567-489a-bcde-1234567890ab';
  const registered = await fetch(`${base}/devices/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ installationId, platform: 'android', appVersion: 'test' }),
  });
  assert.equal(registered.status, 201);
  authorization = `Bearer ${installationId}`;
  return config;
}

const post = (body, headers = { 'content-type': 'application/json' }) =>
  fetch(`${base}/resolve`, {
    method: 'POST',
    headers: { authorization, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

async function asRole(role, work) {
  const previous = storeRole();
  store.setRole(installationId, role);
  try {
    return await work();
  } finally {
    store.setRole(installationId, previous);
  }
}

function storeRole() {
  return store.getRole(installationId);
}

before(() => start());
after(() =>
  servers.forEach((s) => {
    s.closeAllConnections();
    s.close();
  }),
);

test('GET /health', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('dispositivo nuevo: FREE, identificado y con permisos limitados', async () => {
  const res = await fetch(`${base}/me`, { headers: { authorization } });
  assert.equal(res.status, 200);
  const account = await res.json();
  assert.equal(account.role, 'FREE');
  assert.equal(account.entitlements.maxVideoHeight, 720);
  assert.equal(account.entitlements.maxAudioBitrate, 192);
  assert.equal(account.entitlements.whatsapp, false);
});

test('inicio y cierre de sesión de administrador', async () => {
  const adminId = 'c0a80123-4567-489a-bcde-1234567890cd';
  const registered = await fetch(`${base}/devices/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ installationId: adminId, platform: 'android', appVersion: 'test' }),
  });
  assert.equal(registered.status, 201);

  store.addLoginUser('admin@example.com', {
    userId: '4c9f619b-f96f-4dcf-a4c6-11e46ae1b2f3',
    role: 'ADMIN',
    status: 'ACTIVE',
    passwordHash: await hashPassword('correct-password'),
  });

  const login = async (email: string, password: string) =>
    fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        installationId: adminId,
        platform: 'android',
        appVersion: 'test',
      }),
    });

  const invalid = await login('admin@example.com', 'incorrect-password');
  assert.equal(invalid.status, 401);
  assert.equal((await invalid.json()).error.message, 'Correo o contraseña incorrectos.');

  const authenticated = await login('admin@example.com', 'correct-password');
  assert.equal(authenticated.status, 200);
  assert.equal((await authenticated.json()).role, 'ADMIN');
  const adminAuthorization = { authorization: `Bearer ${adminId}` };
  const me = await fetch(`${base}/me`, { headers: adminAuthorization });
  assert.equal((await me.json()).role, 'ADMIN');

  const logout = await fetch(`${base}/auth/logout`, {
    method: 'POST',
    headers: adminAuthorization,
  });
  assert.equal(logout.status, 200);
  assert.equal((await logout.json()).role, 'FREE');
  const repeatedLogout = await fetch(`${base}/auth/logout`, {
    method: 'POST',
    headers: adminAuthorization,
  });
  assert.equal(repeatedLogout.status, 401);
});

test('FREE: /resolve limita video a 720p y audio a 192 kbps', async () => {
  const res = await post({ url: 'https://www.youtube.com/watch?v=abc123' });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.platform, 'youtube');
  const videoFormats = data.formats.filter((f) => f.mediaType === 'video');
  const audioFormats = data.formats.filter((f) => f.mediaType === 'audio');
  assert.deepEqual(videoFormats.map((f) => f.quality), ['720p', '480p', '360p']);
  assert.deepEqual(audioFormats.map((f) => f.bitrate), [128, 192, 128, 192]);
  assert.ok(videoFormats.every((f) => f.url.startsWith(`${base}/download?t=`)));
  assert.deepEqual(
    data.lockedFormats.filter((f) => f.mediaType === 'video').map((f) => f.quality),
    ['4K', '2K', '1080p'],
  );
  assert.deepEqual(
    data.lockedFormats.filter((f) => f.mediaType === 'audio').map((f) => f.bitrate),
    [320, 320],
  );
  assert.ok(data.lockedFormats.every((f) => !('url' in f)));
});

test('FREE: resuelve TikTok directamente con tope de plan Free', async () => {
  const res = await post({ url: 'https://www.tiktok.com/@a/video/7300' });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.platform, 'tiktok');
  assert.ok(data.formats.some((f) => f.mediaType === 'audio'));
  assert.ok(data.formats.some((f) => f.mediaType === 'image'));
});

test('FREE: requiere autorización TikTok en exportación oficial y rechaza calidades premium', async () => {
  const headers = { authorization, 'content-type': 'application/json' };
  const tiktokExportWithoutGrant = await fetch(`${base}/downloads`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      platform: 'tiktok',
      mediaType: 'video',
      sourceUrl: 'https://v16-webapp-prime.tiktok.com/video/1?sig=temporary',
    }),
  });
  assert.equal(tiktokExportWithoutGrant.status, 401);
  assert.equal((await tiktokExportWithoutGrant.json()).error.code, 'UNAUTHORIZED');

  const account = await store.authenticate(installationId);
  const sourceUrl = 'https://v16-webapp-prime.tiktok.com/video/1?sig=temporary';
  const grant = signTikTokDownloadGrant(
    sourceUrl,
    account.userId,
    account.deviceId,
    testSecret,
    60,
  );
  const authorizedTikTok = await fetch(`${base}/downloads`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      platform: 'tiktok',
      mediaType: 'video',
      sourceUrl,
      tiktokGrant: grant,
    }),
  });
  assert.equal(authorizedTikTok.status, 201);
  const registeredTikTok = await authorizedTikTok.json();
  assert.equal(store.getDownload(registeredTikTok.downloadId)?.platform, 'TIKTOK');
  assert.equal('sourceUrl' in (store.getDownload(registeredTikTok.downloadId) ?? {}), false);

  const foreignGrant = signTikTokDownloadGrant(
    sourceUrl,
    account.userId,
    '00000000-0000-4000-8000-000000000000',
    testSecret,
    60,
  );
  const unauthorizedTikTok = await fetch(`${base}/downloads`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      platform: 'tiktok',
      mediaType: 'video',
      sourceUrl,
      tiktokGrant: foreignGrant,
    }),
  });
  assert.equal(unauthorizedTikTok.status, 401);

  const highQuality = await fetch(`${base}/downloads`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ platform: 'youtube', mediaType: 'video', height: 1080 }),
  });
  assert.equal(highQuality.status, 403);

  const started = await fetch(`${base}/downloads`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      platform: 'youtube',
      mediaType: 'video',
      height: 480,
      sizeBytes: 1200,
    }),
  });
  assert.equal(started.status, 201);
  const record = await started.json();
  const stored = store.getDownload(record.downloadId);
  assert.equal(stored?.status, 'STARTED');
  assert.equal('url' in (stored ?? {}), false);

  const secondInstallationId = 'c0a80123-4567-489a-bcde-1234567890cd';
  const secondRegistration = await fetch(`${base}/devices/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      installationId: secondInstallationId,
      platform: 'android',
      appVersion: 'test',
    }),
  });
  assert.equal(secondRegistration.status, 201);
  const foreignUpdate = await fetch(`${base}/downloads/${record.downloadId}`, {
    method: 'PATCH',
    headers: {
      authorization: `Bearer ${secondInstallationId}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ status: 'COMPLETED', sizeBytes: 1000 }),
  });
  assert.equal(foreignUpdate.status, 404);

  const finished = await fetch(`${base}/downloads/${record.downloadId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'COMPLETED', sizeBytes: 1000 }),
  });
  assert.equal(finished.status, 200);
  assert.equal(store.getDownload(record.downloadId)?.status, 'COMPLETED');
});

test('PREMIUM: devuelve todas las resoluciones disponibles', async () => {
  await asRole('PREMIUM', async () => {
    const res = await post({ url: 'https://www.youtube.com/watch?v=abc123' });
    assert.equal(res.status, 200);
    const data = await res.json();
    const videos = data.formats.filter((f) => f.mediaType === 'video');
    assert.deepEqual(videos.map((f) => f.quality), [
      '4K',
      '2K',
      '1080p',
      '720p',
      '480p',
      '360p',
    ]);
    assert.equal(data.formats.filter((f) => f.mediaType === 'audio').length, 6);
  });
});

test('GET /download: invalida formatos premium si el rol volvió a FREE', async () => {
  await asRole('PREMIUM', async () => {
    const data = await (await post({ url: 'https://www.youtube.com/watch?v=abc123' })).json();
    const high = data.formats.find((format) => format.height === 1080);
    store.setRole(installationId, 'FREE');
    const response = await fetch(high.url);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'PLAN_REQUIRED');
    store.setRole(installationId, 'PREMIUM');
  });
});

test('POST /resolve: TikTok resuelve formatos directos de video, audio e imagen', async () => {
  await asRole('PREMIUM', async () => {
    const response = await post({ url: 'https://www.tiktok.com/@a/video/7300' });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.ok(data.formats.some((f) => f.mediaType === 'video'));
    assert.ok(data.formats.some((f) => f.mediaType === 'audio'));
    assert.ok(data.formats.some((f) => f.mediaType === 'image'));
  });
});

test('POST /resolve: errores tipificados', async () => {
  const cases = [
    [{ url: 'https://www.youtube.com/watch?v=private' }, 403, 'PRIVATE_CONTENT'],
    [{ url: 'https://www.youtube.com/watch?v=gone' }, 404, 'NOT_AVAILABLE'],
    [{ url: 'https://www.youtube.com/watch?v=botcheck' }, 502, 'RESOLVER_DOWN'],
    [{ url: 'https://www.youtube.com/watch?v=drm' }, 422, 'DRM_PROTECTED'],
    [{ url: 'https://evil.io/x' }, 400, 'UNSUPPORTED_PLATFORM'],
    [{ url: 'https://169.254.169.254/' }, 400, 'INVALID_URL'],
    [{ url: 123 }, 400, 'INVALID_URL'],
  ];
  for (const [body, status, code] of cases) {
    const res = await post(body);
    assert.equal(res.status, status, JSON.stringify(body));
    assert.equal((await res.json()).error.code, code);
  }
});

test('POST /resolve: tiempo agotado y cuerpo demasiado grande', async () => {
  const slow = await post({ url: 'https://www.youtube.com/watch?v=slow' });
  assert.equal(slow.status, 504);
  const big = await post(JSON.stringify({ url: 'https://youtu.be/' + 'a'.repeat(6000) }));
  assert.equal(big.status, 413);
  assert.equal((await big.json()).error.code, 'PAYLOAD_TOO_LARGE');
  const noType = await post({ url: 'https://youtu.be/abc' }, {});
  assert.equal(noType.status, 400);
});

test('GET /download: une video+audio por ffmpeg y entrega MP4 en streaming', async () => {
  await asRole('PREMIUM', async () => {
    const data = await (await post({ url: 'https://www.youtube.com/watch?v=abc123' })).json();
    const f1080 = data.formats.find((f) => f.height === 1080);
    const res = await fetch(f1080.url);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'video/mp4');
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal(bytes.length, 4096);

    const calls = readFileSync(logFile, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const args = calls[calls.length - 1];
    assert.ok(args.includes('-protocol_whitelist'));
    const inputs = args.filter((_, i) => args[i - 1] === '-i');
    assert.equal(inputs.length, 2);
    assert.ok(inputs[0].includes('avc1.640028'), 'elige el video H.264 de 1080p');
    assert.ok(inputs[1].includes('audio-m4a'), 'prefiere audio AAC');
  });
});

test('GET /download: entrega audio MP3 con formato y bitrate firmados', async () => {
  await asRole('PREMIUM', async () => {
    const data = await (await post({ url: 'https://www.youtube.com/watch?v=abc123' })).json();
    const format = data.formats.find((f) => f.id === 'audio-mp3-320');
    const res = await fetch(format.url);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'audio/mpeg');
    assert.match(res.headers.get('content-disposition'), /audio\.mp3/);
    assert.equal((await res.arrayBuffer()).byteLength, 4096);
  });
});

test('GET /download: token inválido o manipulado', async () => {
  const bad = await fetch(`${base}/download?t=basura`);
  assert.equal(bad.status, 401);
  const none = await fetch(`${base}/download`);
  assert.equal(none.status, 401);
});

test('GET /download: error de ffmpeg antes de emitir datos devuelve JSON, no un archivo roto', async () => {
  await asRole('PREMIUM', async () => {
    const data = await (await post({ url: 'https://www.youtube.com/watch?v=abc123' })).json();
    process.env.FAKE_FFMPEG_FAIL = '1';
    const res = await fetch(data.formats[0].url);
    delete process.env.FAKE_FFMPEG_FAIL;
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error.code, 'RESOLVER_DOWN');
  });
});

test('rutas desconocidas y límite por IP', async () => {
  assert.equal((await fetch(`${base}/admin`)).status, 404);
  assert.equal((await fetch(`${base}/resolve`)).status, 404); // GET no permitido

  const limited = await start({ ratePerMinute: 3 });
  assert.ok(limited);
  const results = [];
  for (let i = 0; i < 5; i += 1) results.push((await post({ url: 'https://evil.io/x' })).status);
  assert.deepEqual(results.slice(0, 2), [400, 400]);
  assert.deepEqual(results.slice(2), [429, 429, 429]);
  assert.ok(existsSync(logFile));
});
