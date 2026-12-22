import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHmac } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

import { hostOf, platformOf, validatePageUrl } from './allowlist.ts';
import { loadConfig } from './config.ts';
import { ApiError } from './errors.ts';
import { persistence, prisma } from './database.ts';
import { hashPassword, verifyPassword } from './password.ts';
import {
  availableHeights,
  buildResolveResponse,
  selectAudioStream,
  selectStreams,
} from './formats.ts';
import {
  assertAudioAllowed,
  assertPlatformAllowed,
  assertVideoAllowed,
  entitlementsForRole,
} from './plans.ts';
import type { Account, DevicePlatform, MediaPlatform, Persistence } from './persistence.ts';
import { streamAudio, streamMerged } from './stream.ts';
import { signToken, verifyToken } from './token.ts';
import { createInfoProvider } from './ytdlp.ts';
import {
  createTikTokPortability,
  hashTikTokDownloadUrl,
  isTikTokMediaUrl,
  TIKTOK_APP_CALLBACK_URI,
  verifyTikTokDownloadGrant,
} from './tiktok.ts';
import type { BackendConfig } from './types.ts';

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'",
  'Referrer-Policy': 'no-referrer',
};
const DUMMY_PASSWORD_HASH = hashPassword('invalid-login-password');

const JSON_GZIP_MIN_BYTES = 512;

function sendJson(res: ServerResponse, status: number, body: unknown, req?: IncomingMessage) {
  const payload = Buffer.from(JSON.stringify(body), 'utf8');
  const acceptsGzip = /\bgzip\b/i.test(String(req?.headers['accept-encoding'] ?? ''));
  if (acceptsGzip && payload.length >= JSON_GZIP_MIN_BYTES) {
    const compressed = gzipSync(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      Vary: 'Accept-Encoding',
      ...SECURITY_HEADERS,
    });
    res.end(compressed);
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS });
  res.end(payload);
}

const sendError = (res: ServerResponse, error: unknown) => {
  const e = error instanceof ApiError ? error : new ApiError('RESOLVER_DOWN');
  if (e.code === 'PAYLOAD_TOO_LARGE') {
    // Responder 413 y cortar la conexión: no se sigue leyendo un cuerpo que ya sabemos que es excesivo.
    res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8', Connection: 'close', ...SECURITY_HEADERS });
    res.end(JSON.stringify({ error: { code: e.code, message: e.message } }), () => res.socket?.destroy());
    return;
  }
  sendJson(res, e.status, { error: { code: e.code, message: e.message } });
};

/** Lee el cuerpo con tope de tamaño (4 KB): /resolve solo recibe { url }. */
function readJson(req: IncomingMessage, limit = 4096): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        req.removeAllListeners('data');
        req.pause();
        reject(new ApiError('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new ApiError('INVALID_URL'));
      }
    });
    req.on('error', () => reject(new ApiError('INVALID_URL')));
  });
}

function createRateLimiter(config: BackendConfig, store: Persistence) {
  const windowStart = () => new Date(Math.floor(Date.now() / 60_000) * 60_000);
  const hashedKey = (key: string) =>
    createHmac('sha256', config.appSecret).update(key).digest('hex');
  return async (identity: string | null, ip: string) => {
    const window = windowStart();
    const keys = new Set([...(identity ? [`device:${identity}`] : []), `ip:${ip}`]);
    for (const key of keys) {
      const count = await store.incrementRateLimit(hashedKey(key), window);
      if (count > config.ratePerMinute) throw new ApiError('RATE_LIMITED');
    }
  };
}

function bearerToken(req: IncomingMessage) {
  const match = /^Bearer ([0-9a-f-]{36})$/i.exec(String(req.headers.authorization ?? ''));
  if (!match) throw new ApiError('UNAUTHORIZED');
  return match[1];
}

function isAccountActive(account: Account) {
  if (account.status !== 'ACTIVE') throw new ApiError('ACCOUNT_SUSPENDED');
  return account;
}

function parseDevicePlatform(value: unknown): DevicePlatform {
  if (value === 'android') return 'ANDROID';
  if (value === 'ios') return 'IOS';
  if (value === 'other') return 'OTHER';
  throw new ApiError('INVALID_URL');
}

function parseMediaPlatform(value: unknown): MediaPlatform {
  const platform = String(value ?? '').toLowerCase();
  if (['youtube', 'tiktok', 'instagram', 'facebook', 'whatsapp'].includes(platform)) {
    return platform.toUpperCase() as MediaPlatform;
  }
  throw new ApiError('UNSUPPORTED_PLATFORM');
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError('INVALID_URL');
  return value as Record<string, unknown>;
}

export function createApp(config: BackendConfig = loadConfig(), store: Persistence = persistence) {
  const getInfo = createInfoProvider(config);
  const tiktok = createTikTokPortability(config, store);
  const limit = createRateLimiter(config, store);
  let activeStreams = 0;

  const clientIp = (req: IncomingMessage) => (config.clientIpHeader && req.headers[config.clientIpHeader]?.toString().split(',')[0].trim()) || req.socket.remoteAddress || 'unknown';

  async function requireAccount(req: IncomingMessage) {
    const account = await store.authenticate(bearerToken(req));
    if (!account) throw new ApiError('UNAUTHORIZED');
    return isAccountActive(account);
  }

  async function handleRegisterDevice(req: IncomingMessage, res: ServerResponse) {
    await limit(null, clientIp(req));
    if (!String(req.headers['content-type'] ?? '').includes('application/json')) throw new ApiError('INVALID_URL');
    const body = asObject(await readJson(req));
    const installationId = body.installationId;
    if (typeof installationId !== 'string' || !/^[0-9a-f-]{36}$/i.test(installationId)) {
      throw new ApiError('INVALID_URL');
    }
    const appVersion =
      typeof body.appVersion === 'string' && body.appVersion.length <= 32
        ? body.appVersion
        : 'unknown';
    const account = isAccountActive(
      await store.registerDevice({
        installationId,
        appVersion,
        platform: parseDevicePlatform(body.platform),
      }),
    );
    sendJson(res, 201, { ...account, entitlements: entitlementsForRole(account.role, config) });
  }

  async function handleLogin(req: IncomingMessage, res: ServerResponse) {
    await limit(null, clientIp(req));
    if (!String(req.headers['content-type'] ?? '').includes('application/json')) throw new ApiError('INVALID_URL');
    const body = asObject(await readJson(req));
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const installationId = body.installationId;
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 254 ||
      password.length === 0 ||
      password.length > 256 ||
      typeof installationId !== 'string' ||
      !/^[0-9a-f-]{36}$/i.test(installationId)
    ) {
      throw new ApiError('UNAUTHORIZED', 'Correo o contraseña incorrectos.');
    }

    const user = await store.findUserForLogin(email);
    const passwordMatches = verifyPassword(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || user.role !== 'ADMIN' || !passwordMatches) {
      throw new ApiError('UNAUTHORIZED', 'Correo o contraseña incorrectos.');
    }
    if (user.status !== 'ACTIVE') throw new ApiError('ACCOUNT_SUSPENDED');

    const account = await store.loginDevice({
      installationId,
      appVersion:
        typeof body.appVersion === 'string' && body.appVersion.length <= 32
          ? body.appVersion
          : 'unknown',
      platform: parseDevicePlatform(body.platform),
      userId: user.userId,
    });
    sendJson(res, 200, { ...account, entitlements: entitlementsForRole(account.role, config) });
  }

  async function handleLogout(req: IncomingMessage, res: ServerResponse) {
    const installationId = bearerToken(req);
    const account = await requireAccount(req);
    if (account.role !== 'ADMIN') throw new ApiError('UNAUTHORIZED');
    await limit(account.deviceId, clientIp(req));
    const loggedOut = await store.logoutDevice(installationId);
    if (!loggedOut) throw new ApiError('UNAUTHORIZED');
    sendJson(res, 200, { ...loggedOut, entitlements: entitlementsForRole(loggedOut.role, config) });
  }

  async function handleMe(req: IncomingMessage, res: ServerResponse) {
    const account = await requireAccount(req);
    await limit(account.deviceId, clientIp(req));
    sendJson(res, 200, {
      ...account,
      entitlements: entitlementsForRole(account.role, config),
    });
  }

  async function handleResolve(req: IncomingMessage, res: ServerResponse) {
    const account = await requireAccount(req);
    await limit(account.deviceId, clientIp(req));
    if (!String(req.headers['content-type'] ?? '').includes('application/json')) throw new ApiError('INVALID_URL');
    const body = asObject(await readJson(req));
    const { url: pageUrl } = validatePageUrl(body.url);
    const platform = platformOf(hostOf(pageUrl));
    if (!platform) throw new ApiError('UNSUPPORTED_PLATFORM');
    if (platform === 'tiktok') {
      assertPlatformAllowed(account.role, platform);
      throw new ApiError(
        'NOT_AVAILABLE',
        'Para descargar tus publicaciones, conecta tu cuenta y solicita una exportación oficial de TikTok.',
      );
    }
    assertPlatformAllowed(account.role, platform);

    const jobId = await store.createJob(account.deviceId);
    try {
      let info;
      try {
        info = await getInfo(pageUrl);
      } catch (error) {
        const code = error instanceof ApiError ? error.code : 'RESOLVER_DOWN';
        const day = new Date();
        day.setUTCHours(0, 0, 0, 0);
        await store.recordProviderError(
          config.extractorVersion,
          code,
          day,
        );
        throw error;
      }
      const entitlements = entitlementsForRole(account.role, config);
      const response = buildResolveResponse(info, {
        pageUrl,
        config,
        userId: account.userId,
        deviceId: account.deviceId,
        maxVideoHeight: entitlements.maxVideoHeight,
        maxAudioBitrate: entitlements.maxAudioBitrate,
      });
      await store.finishJob(jobId, 'SUCCEEDED');
      sendJson(res, 200, response, req);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'RESOLVER_DOWN';
      await store.finishJob(jobId, 'FAILED', code);
      throw error;
    }
  }

  async function handleCreateDownload(req: IncomingMessage, res: ServerResponse) {
    const account = await requireAccount(req);
    await limit(account.deviceId, clientIp(req));
    if (!String(req.headers['content-type'] ?? '').includes('application/json')) throw new ApiError('INVALID_URL');
    const body = asObject(await readJson(req, 16 * 1024));
    const platform = parseMediaPlatform(body.platform);
    if (platform === 'TIKTOK') {
      if (!isTikTokMediaUrl(body.sourceUrl)) throw new ApiError('UNAUTHORIZED');
      const grant = verifyTikTokDownloadGrant(body.tiktokGrant, config.appSecret);
      if (
        grant.uid !== account.userId ||
        grant.did !== account.deviceId ||
        grant.urlHash !== hashTikTokDownloadUrl(body.sourceUrl)
      ) {
        throw new ApiError('UNAUTHORIZED');
      }
    } else {
      assertPlatformAllowed(account.role, platform.toLowerCase());
    }

    const mediaType = body.mediaType === 'audio' ? 'audio' : 'video';
    const height =
      typeof body.height === 'number' && Number.isInteger(body.height) ? body.height : null;
    const bitrate =
      typeof body.bitrate === 'number' && Number.isInteger(body.bitrate) ? body.bitrate : null;
    const sizeBytes =
      typeof body.sizeBytes === 'number' &&
      Number.isSafeInteger(body.sizeBytes) &&
      body.sizeBytes >= 0
        ? BigInt(body.sizeBytes)
        : null;
    if (mediaType === 'video' && height !== null) assertVideoAllowed(account.role, height, config);
    if (mediaType === 'audio' && bitrate !== null) assertAudioAllowed(account.role, bitrate, config);

    const created = await store.createDownload({
      userId: account.userId,
      deviceId: account.deviceId,
      platform,
      height: mediaType === 'video' ? height : null,
      sizeBytes,
    });
    sendJson(res, 201, created);
  }

  async function handleFinishDownload(req: IncomingMessage, res: ServerResponse, downloadId: string) {
    const account = await requireAccount(req);
    await limit(account.deviceId, clientIp(req));
    if (!String(req.headers['content-type'] ?? '').includes('application/json')) throw new ApiError('INVALID_URL');
    const body = asObject(await readJson(req));
    if (body.status !== 'COMPLETED' && body.status !== 'FAILED') throw new ApiError('INVALID_URL');
    const sizeBytes =
      typeof body.sizeBytes === 'number' &&
      Number.isSafeInteger(body.sizeBytes) &&
      body.sizeBytes >= 0
        ? BigInt(body.sizeBytes)
        : undefined;
    const errorCode =
      typeof body.errorCode === 'string' && /^[A-Z0-9_]{1,64}$/.test(body.errorCode)
        ? body.errorCode
        : null;
    const updated = await store.finishDownload({
      downloadId,
      deviceId: account.deviceId,
      status: body.status,
      sizeBytes,
      errorCode,
    });
    if (!updated) throw new ApiError('NOT_AVAILABLE');
    sendJson(res, 200, { ok: true });
  }

  async function handleDownload(req: IncomingMessage, res: ServerResponse, query: URLSearchParams) {
    const payload = verifyToken(query.get('t'), config.appSecret);
    const { url: pageUrl } = validatePageUrl(payload.u); // el token está firmado, pero se revalida igual
    const platform = platformOf(hostOf(pageUrl));
    if (!platform || payload.p !== platform) throw new ApiError('INVALID_TOKEN');
    if (platform === 'tiktok')
      throw new ApiError('NOT_AVAILABLE', 'TikTok solo admite descargas desde tu exportación oficial.');
    const account = await store.getAccount(payload.uid);
    if (!account) throw new ApiError('UNAUTHORIZED');
    isAccountActive({ ...account, deviceId: payload.did });
    await limit(payload.did, clientIp(req));
    assertPlatformAllowed(account.role, platform);
    if (payload.mediaType === 'audio') {
      assertAudioAllowed(account.role, payload.bitrate ?? 0, config);
    } else {
      assertVideoAllowed(account.role, payload.h ?? 0, config);
    }
    if (activeStreams >= config.maxConcurrentStreams) throw new ApiError('RATE_LIMITED', 'Hay demasiadas descargas en curso. Inténtalo en un momento.');

    const info = await getInfo(pageUrl);
    const mediaType = payload.mediaType ?? 'video';
    if (mediaType === 'audio') {
      if (
        !['mp3', 'm4a'].includes(payload.ext ?? '') ||
        ![128, 192, 320].includes(payload.bitrate ?? 0)
      )
        throw new ApiError('NOT_AVAILABLE');
      const audio = selectAudioStream(info);
      if (!audio) throw new ApiError('NOT_AVAILABLE');
      const sizeEstimate = info.duration
        ? Math.round(((payload.bitrate ?? 0) * 1000 * info.duration) / 8)
        : null;
      activeStreams += 1;
      streamAudio(res, audio, {
        config,
        sizeEstimate,
        ext: payload.ext as 'mp3' | 'm4a',
        bitrate: payload.bitrate!,
        onFinish: () => (activeStreams -= 1),
      });
      return;
    }

    if (mediaType !== 'video' || !Number.isInteger(payload.h)) throw new ApiError('NOT_AVAILABLE');
    const height = payload.h!;
    if (!availableHeights(info).includes(height)) throw new ApiError('NOT_AVAILABLE');
    const selection = selectStreams(info, height);
    if (!selection) throw new ApiError('NOT_AVAILABLE');

    const streams = selection.audio ? [selection.video, selection.audio] : [selection.video];
    const size = streams.reduce((sum, f) => sum + (f.filesize ?? f.filesize_approx ?? 0), 0) || null;
    activeStreams += 1;
    streamMerged(res, selection, { config, sizeEstimate: size, onFinish: () => (activeStreams -= 1) });
  }

  async function handleTikTokOAuthStart(req: IncomingMessage, res: ServerResponse) {
    const account = await requireAccount(req);
    await limit(account.deviceId, clientIp(req));
    const authorizationUrl = await tiktok.startAuthorization(account.userId, account.deviceId);
    sendJson(res, 200, { authorizationUrl });
  }

  async function handleTikTokOAuthCallback(url: URL, res: ServerResponse) {
    let status: 'connected' | 'error' = 'error';
    try {
      if (!url.searchParams.has('error')) {
        await tiktok.completeAuthorization(url.searchParams.get('code'), url.searchParams.get('state'));
        status = 'connected';
      }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'RESOLVER_DOWN';
      console.warn('[tiktok] OAuth callback failed:', code);
    }
    res.writeHead(303, {
      Location: `${TIKTOK_APP_CALLBACK_URI}?status=${status}`,
      ...SECURITY_HEADERS,
    });
    res.end();
  }

  async function handleTikTokConnection(req: IncomingMessage, res: ServerResponse) {
    const account = await requireAccount(req);
    await limit(account.deviceId, clientIp(req));
    sendJson(res, 200, await tiktok.connectionInfo(account.userId));
  }

  async function handleTikTokExportCreate(req: IncomingMessage, res: ServerResponse) {
    const account = await requireAccount(req);
    await limit(account.deviceId, clientIp(req));
    sendJson(res, 201, await tiktok.requestExport(account.userId, account.deviceId));
  }

  async function handleTikTokExportStatus(
    req: IncomingMessage,
    res: ServerResponse,
    requestId: string,
  ) {
    const account = await requireAccount(req);
    await limit(account.deviceId, clientIp(req));
    sendJson(res, 200, await tiktok.exportStatus(account.userId, requestId));
  }

  async function handleTikTokLatestExportStatus(req: IncomingMessage, res: ServerResponse) {
    const account = await requireAccount(req);
    await limit(account.deviceId, clientIp(req));
    sendJson(res, 200, await tiktok.latestExportStatus(account.userId, account.deviceId));
  }

  async function handleTikTokExportVideos(
    req: IncomingMessage,
    res: ServerResponse,
    requestId: string,
  ) {
    const account = await requireAccount(req);
    await limit(account.deviceId, clientIp(req));
    const videos = await tiktok.exportVideos(account.userId, account.deviceId, requestId);
    sendJson(res, 200, { videos });
  }

  const server = createServer(async (req, res) => {
    const started = Date.now();
    const url = new URL(req.url ?? '/', 'http://local');
    // Log mínimo: método, ruta (sin query: contiene el token) y estado. Nunca enlaces ni IPs.
    res.on('finish', () => console.log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`));

    try {
      if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { ok: true, uptime: Math.round(process.uptime()) });
      if (req.method === 'POST' && url.pathname === '/devices/register') return await handleRegisterDevice(req, res);
      if (req.method === 'POST' && url.pathname === '/auth/login') return await handleLogin(req, res);
      if (req.method === 'POST' && url.pathname === '/auth/logout') return await handleLogout(req, res);
      if (req.method === 'GET' && url.pathname === '/me') return await handleMe(req, res);
      if (req.method === 'POST' && url.pathname === '/tiktok/oauth/start') return await handleTikTokOAuthStart(req, res);
      if (req.method === 'GET' && url.pathname === '/tiktok/oauth/callback') return await handleTikTokOAuthCallback(url, res);
      if (req.method === 'GET' && url.pathname === '/tiktok/connection') return await handleTikTokConnection(req, res);
      if (req.method === 'POST' && url.pathname === '/tiktok/exports') return await handleTikTokExportCreate(req, res);
      if (req.method === 'GET' && url.pathname === '/tiktok/exports/latest') return await handleTikTokLatestExportStatus(req, res);
      const tiktokExportVideos = /^\/tiktok\/exports\/(\d+)\/videos$/.exec(url.pathname);
      if (req.method === 'GET' && tiktokExportVideos) {
        return await handleTikTokExportVideos(req, res, tiktokExportVideos[1]!);
      }
      const tiktokExportStatus = /^\/tiktok\/exports\/(\d+)$/.exec(url.pathname);
      if (req.method === 'GET' && tiktokExportStatus) {
        return await handleTikTokExportStatus(req, res, tiktokExportStatus[1]!);
      }
      if (req.method === 'POST' && url.pathname === '/resolve') return await handleResolve(req, res);
      if (req.method === 'POST' && url.pathname === '/downloads') return await handleCreateDownload(req, res);
      const finishDownload = /^\/downloads\/([0-9a-f-]{36})$/i.exec(url.pathname);
      if (req.method === 'PATCH' && finishDownload) {
        return await handleFinishDownload(req, res, finishDownload[1]!);
      }
      if (req.method === 'GET' && url.pathname === '/download') return await handleDownload(req, res, url.searchParams);
      throw new ApiError('NOT_AVAILABLE', 'Ruta no encontrada.');
    } catch (error) {
      if (!res.headersSent) sendError(res, error);
      else res.destroy();
    }
  });

  server.headersTimeout = 66_000;
  server.requestTimeout = 0; // /download puede tardar: lo acota streamTimeoutMs
  server.keepAliveTimeout = 65_000;
  const cleanupTimer = setInterval(() => {
    store.cleanupRateLimits(new Date(Date.now() - 24 * 60 * 60_000)).catch(() =>
      console.error('[database] no se pudo limpiar rate_limits'),
    );
    store.cleanupTikTokOAuthStates(new Date()).catch(() =>
      console.error('[database] no se pudieron limpiar estados OAuth de TikTok'),
    );
  }, 60 * 60_000);
  cleanupTimer.unref();
  server.on('close', () => clearInterval(cleanupTimer));
  return server;
}

// Arranque directo: `node dist/server.js`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const server = createApp(config);
  server.listen(config.port, config.host, () => console.log(`SaveClip backend escuchando en :${config.port}`));
  const stop = () => server.close(() => prisma.$disconnect().finally(() => process.exit(0)));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

export { signToken };
