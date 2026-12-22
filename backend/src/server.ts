import compress from '@fastify/compress';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify from 'fastify';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHmac } from 'node:crypto';
import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { ZodError } from 'zod';

import { hostOf, platformOf, validatePageUrl } from './allowlist.ts';
import { createAuthService } from './auth/authService.ts';
import { createAuthRateLimiter } from './auth/rateLimit.ts';
import { loadConfig } from './config.ts';
import { persistence, prisma } from './database.ts';
import { createEmailProvider } from './email.ts';
import { ApiError } from './errors.ts';
import {
  availableHeights,
  buildResolveResponse,
  selectAudioStream,
  selectStreams,
} from './formats.ts';
import { authenticateRequest } from './middleware/authGuard.ts';
import { hashPassword, verifyPassword } from './password.ts';
import type { DevicePlatform, MediaPlatform, Persistence } from './persistence.ts';
import {
  assertAudioAllowed,
  assertPlatformAllowed,
  assertVideoAllowed,
  entitlementsForRole,
  resolveEffectiveRole,
} from './plans.ts';
import { registerAuthRoutes } from './routes/authRoutes.ts';
import { registerAdminRoutes } from './routes/adminRoutes.ts';
import { registerPaymentRoutes } from './routes/paymentRoutes.ts';
import { ManualPaymentProvider } from './payments/paymentProvider.ts';
import { createPaymentService } from './payments/paymentService.ts';
import { createReceiptStorage } from './payments/receiptStorage.ts';
import { streamAudio, streamMerged } from './stream.ts';
import {
  createTikTokPortability,
  hashTikTokDownloadUrl,
  isTikTokMediaUrl,
  TIKTOK_APP_CALLBACK_URI,
  verifyTikTokDownloadGrant,
} from './tiktok.ts';
import { signToken, verifyToken } from './token.ts';
import type { BackendConfig } from './types.ts';
import { createInfoProvider } from './ytdlp.ts';

let dummyHashPromise: Promise<string> | null = null;
const getDummyHash = () => {
  if (!dummyHashPromise) dummyHashPromise = hashPassword('invalid-login-password');
  return dummyHashPromise;
};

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

function bearerUuid(req: FastifyRequest) {
  const match = /^Bearer ([0-9a-f-]{36})$/i.exec(String(req.headers.authorization ?? ''));
  if (!match) throw new ApiError('UNAUTHORIZED');
  return match[1]!;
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

export function createFastifyApp(
  config: BackendConfig = loadConfig(),
  store: Persistence = persistence,
): FastifyInstance {
  const app = Fastify({
    logger: false,
    bodyLimit: 16 * 1024,
    keepAliveTimeout: 65_000,
    requestTimeout: 0,
  });
  app.server.headersTimeout = 66_000;

  const getInfo = createInfoProvider(config);
  const tiktok = createTikTokPortability(config, store);
  const limit = createRateLimiter(config, store);
  const authLimiter = createAuthRateLimiter(config.appSecret);
  const emailProvider = createEmailProvider({
    provider: config.emailProvider,
    resendApiKey: config.resendApiKey,
    from: config.emailFrom,
    appUrl: config.appPublicUrl,
  });
  const authService = createAuthService({ config, store, emailProvider, authLimiter });
  const paymentProvider = new ManualPaymentProvider(process.env);
  const receiptStorage = createReceiptStorage(process.env, config.appSecret, config.publicUrl);
  const paymentService = createPaymentService({
    store,
    provider: paymentProvider,
    storage: receiptStorage,
  });
  let activeStreams = 0;

  const clientIp = (req: FastifyRequest) =>
    (config.clientIpHeader && req.headers[config.clientIpHeader]?.toString().split(',')[0]?.trim()) ||
    req.ip ||
    'unknown';

  app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"] } },
    referrerPolicy: { policy: 'no-referrer' },
  });
  app.register(cors, {
    origin: config.corsOrigins.length > 0 ? config.corsOrigins : false,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Client'],
  });
  app.register(compress, { global: true, threshold: 512 });

  // Log mínimo: método, ruta (sin query ni tokens) y estado. Nunca enlaces, contraseñas ni IPs.
  app.addHook('onResponse', async (req, reply) => {
    const pathname = req.url.split('?')[0];
    console.log(`${req.method} ${pathname} ${reply.statusCode} ${Math.round(reply.elapsedTime)}ms`);
  });

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof ZodError) {
      const first = error.issues[0]?.message ?? 'Datos inválidos.';
      return reply.code(400).send({ error: { code: 'INVALID_URL', message: first } });
    }
    const statusCode = (error as { statusCode?: number }).statusCode;
    const code = (error as { code?: string }).code;
    if (statusCode === 413 || code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      const e = new ApiError('PAYLOAD_TOO_LARGE');
      return reply.code(413).send({ error: { code: e.code, message: e.message } });
    }
    if (statusCode === 400 || statusCode === 415 || code?.startsWith('FST_ERR_CTP_')) {
      const e = new ApiError('INVALID_URL');
      return reply.code(400).send({ error: { code: e.code, message: e.message } });
    }
    const e = error instanceof ApiError ? error : new ApiError('RESOLVER_DOWN');
    return reply.code(e.status).send({ error: { code: e.code, message: e.message } });
  });

  app.setNotFoundHandler((_req, reply) => {
    const e = new ApiError('NOT_AVAILABLE', 'Ruta no encontrada.');
    return reply.code(404).send({ error: { code: e.code, message: e.message } });
  });

  registerAuthRoutes(app, { config, store, authService, clientIp });
  registerPaymentRoutes(app, { config, store, paymentService, receiptStorage });
  registerAdminRoutes(app, { config, store, paymentService, authLimiter, clientIp });

  app.get('/health', async () => ({ ok: true, uptime: Math.round(process.uptime()) }));

  app.post('/devices/register', async (req, reply) => {
    await limit(null, clientIp(req));
    const body = asObject(req.body);
    const installationId = body.installationId;
    if (typeof installationId !== 'string' || !/^[0-9a-f-]{36}$/i.test(installationId)) {
      throw new ApiError('INVALID_URL');
    }
    const appVersion =
      typeof body.appVersion === 'string' && body.appVersion.length <= 32
        ? body.appVersion
        : 'unknown';
    const account = await store.registerDevice({
      installationId,
      appVersion,
      platform: parseDevicePlatform(body.platform),
    });
    if (account.status !== 'ACTIVE') throw new ApiError('ACCOUNT_SUSPENDED');
    const plansConfig = await store.getPlansConfig();
    return reply.code(201).send({
      ...account,
      entitlements: entitlementsForRole(account.role, config, plansConfig, account.premiumUntil),
    });
  });

  // Compatibilidad con acceso admin por dispositivo (legacy)
  app.post('/auth/login', async (req, reply) => {
    await limit(null, clientIp(req));
    const body = asObject(req.body);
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
    const { valid } = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || user.role !== 'ADMIN' || !valid) {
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
    const plansConfig = await store.getPlansConfig();
    return reply.code(200).send({
      ...account,
      entitlements: entitlementsForRole(account.role, config, plansConfig, account.premiumUntil),
    });
  });

  app.post('/auth/logout', async (req, reply) => {
    const installationId = bearerUuid(req);
    const account = await authenticateRequest(req, { config, store });
    if (account.role !== 'ADMIN') throw new ApiError('UNAUTHORIZED');
    await limit(account.deviceId, clientIp(req));
    const loggedOut = await store.logoutDevice(installationId);
    if (!loggedOut) throw new ApiError('UNAUTHORIZED');
    const plansConfig = await store.getPlansConfig();
    return reply.code(200).send({
      ...loggedOut,
      entitlements: entitlementsForRole(loggedOut.role, config, plansConfig, loggedOut.premiumUntil),
    });
  });

  app.get('/me', async (req) => {
    const account = await authenticateRequest(req, { config, store });
    await limit(account.deviceId, clientIp(req));
    const plansConfig = await store.getPlansConfig();
    return {
      ...account,
      entitlements: entitlementsForRole(account.role, config, plansConfig, account.premiumUntil),
    };
  });

  const handleResolve = async (req: FastifyRequest, reply: import('fastify').FastifyReply) => {
    const account = await authenticateRequest(req, { config, store });
    await limit(account.deviceId, clientIp(req));
    const body = asObject(req.body);
    const { url: pageUrl } = validatePageUrl(body.url);
    const platform = platformOf(hostOf(pageUrl));
    if (!platform) throw new ApiError('UNSUPPORTED_PLATFORM');
    assertPlatformAllowed(account.effectiveRole, platform);

    const jobId =
      account.authType === 'device' ? await store.createJob(account.deviceId) : null;
    try {
      let info;
      try {
        info = await getInfo(pageUrl);
      } catch (error) {
        const code = error instanceof ApiError ? error.code : 'RESOLVER_DOWN';
        const day = new Date();
        day.setUTCHours(0, 0, 0, 0);
        await store.recordProviderError(config.extractorVersion, code, day);
        throw error;
      }
      const plansConfig = await store.getPlansConfig();
      const entitlements = entitlementsForRole(
        account.role,
        config,
        plansConfig,
        account.premiumUntil,
      );
      const response = buildResolveResponse(info, {
        pageUrl,
        config,
        userId: account.userId,
        deviceId: account.deviceId,
        maxVideoHeight: entitlements.maxVideoHeight,
        maxAudioBitrate: entitlements.maxAudioBitrate,
      });
      if (jobId) await store.finishJob(jobId, 'SUCCEEDED');
      return reply.code(200).send(response);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'RESOLVER_DOWN';
      if (jobId) await store.finishJob(jobId, 'FAILED', code);
      throw error;
    }
  };

  app.post('/resolve', { bodyLimit: 4096 }, handleResolve);
  app.post('/v1/resolve', { bodyLimit: 4096 }, handleResolve);

  app.post('/downloads', async (req, reply) => {
    const account = await authenticateRequest(req, { config, store });
    await limit(account.deviceId, clientIp(req));
    const body = asObject(req.body);
    const platform = parseMediaPlatform(body.platform);
    const isOwnProxyDownload = (() => {
      if (platform !== 'TIKTOK' || body.tiktokGrant != null || typeof body.sourceUrl !== 'string') {
        return false;
      }
      try {
        const parsed = new URL(body.sourceUrl);
        return parsed.pathname === '/download' && parsed.searchParams.has('t');
      } catch {
        return false;
      }
    })();
    if (
      platform === 'TIKTOK' &&
      !isOwnProxyDownload &&
      (body.sourceUrl !== undefined || body.tiktokGrant != null)
    ) {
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
      assertPlatformAllowed(account.effectiveRole, platform.toLowerCase());
    }

    const plansConfig = await store.getPlansConfig();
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
    if (mediaType === 'video' && height !== null) {
      assertVideoAllowed(account.effectiveRole, height, config, plansConfig);
    }
    if (mediaType === 'audio' && bitrate !== null) {
      assertAudioAllowed(account.effectiveRole, bitrate, config, plansConfig);
    }

    const created = await store.createDownload({
      userId: account.userId,
      deviceId: account.deviceId,
      platform,
      height: mediaType === 'video' ? height : null,
      sizeBytes,
    });
    return reply.code(201).send(created);
  });

  app.patch('/downloads/:id', async (req, reply) => {
    const account = await authenticateRequest(req, { config, store });
    await limit(account.deviceId, clientIp(req));
    const downloadId = (req.params as { id: string }).id;
    if (!/^[0-9a-f-]{36}$/i.test(downloadId)) {
      throw new ApiError('NOT_AVAILABLE', 'Ruta no encontrada.');
    }
    const body = asObject(req.body);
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
    return reply.code(200).send({ ok: true });
  });

  app.get('/download', async (req, reply) => {
    const query = req.query as Record<string, string | undefined>;
    const payload = verifyToken(query.t ?? null, config.appSecret);
    const { url: pageUrl } = validatePageUrl(payload.u);
    const platform = platformOf(hostOf(pageUrl));
    if (!platform || payload.p !== platform) throw new ApiError('INVALID_TOKEN');
    const account = await store.getAccount(payload.uid);
    if (!account) throw new ApiError('UNAUTHORIZED');
    if (account.status !== 'ACTIVE') throw new ApiError('ACCOUNT_SUSPENDED');

    const effectiveRole = resolveEffectiveRole(account.role, account.premiumUntil);
    const plansConfig = await store.getPlansConfig();

    await limit(payload.did, clientIp(req));
    assertPlatformAllowed(effectiveRole, platform);
    if (payload.mediaType === 'audio') {
      assertAudioAllowed(effectiveRole, payload.bitrate ?? 0, config, plansConfig);
    } else {
      assertVideoAllowed(effectiveRole, payload.h ?? 0, config, plansConfig);
    }
    if (activeStreams >= config.maxConcurrentStreams) {
      throw new ApiError('RATE_LIMITED', 'Hay demasiadas descargas en curso. Inténtalo en un momento.');
    }

    const info = await getInfo(pageUrl);
    const mediaType = payload.mediaType ?? 'video';
    if (mediaType === 'audio') {
      if (
        !['mp3', 'm4a'].includes(payload.ext ?? '') ||
        ![128, 192, 320].includes(payload.bitrate ?? 0)
      ) {
        throw new ApiError('NOT_AVAILABLE');
      }
      const audio = selectAudioStream(info);
      if (!audio) throw new ApiError('NOT_AVAILABLE');
      const sizeEstimate = info.duration
        ? Math.round(((payload.bitrate ?? 0) * 1000 * info.duration) / 8)
        : null;
      activeStreams += 1;
      reply.hijack();
      streamAudio(reply.raw, audio, {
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
    reply.hijack();
    streamMerged(reply.raw, selection, {
      config,
      sizeEstimate: size,
      pageUrl,
      onFinish: () => (activeStreams -= 1),
    });
  });

  app.post('/tiktok/oauth/start', async (req) => {
    const account = await authenticateRequest(req, { config, store });
    await limit(account.deviceId, clientIp(req));
    return { authorizationUrl: await tiktok.startAuthorization(account.userId, account.deviceId) };
  });

  app.get('/tiktok/oauth/callback', async (req, reply) => {
    const query = req.query as Record<string, string | undefined>;
    let status: 'connected' | 'error' = 'error';
    try {
      if (!query.error) {
        await tiktok.completeAuthorization(query.code ?? null, query.state ?? null);
        status = 'connected';
      }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'RESOLVER_DOWN';
      console.warn('[tiktok] OAuth callback failed:', code);
    }
    return reply.redirect(`${TIKTOK_APP_CALLBACK_URI}?status=${status}`, 303);
  });

  app.get('/tiktok/connection', async (req) => {
    const account = await authenticateRequest(req, { config, store });
    await limit(account.deviceId, clientIp(req));
    return tiktok.connectionInfo(account.userId);
  });

  app.post('/tiktok/exports', async (req, reply) => {
    const account = await authenticateRequest(req, { config, store });
    await limit(account.deviceId, clientIp(req));
    return reply.code(201).send(await tiktok.requestExport(account.userId, account.deviceId));
  });

  app.get('/tiktok/exports/latest', async (req) => {
    const account = await authenticateRequest(req, { config, store });
    await limit(account.deviceId, clientIp(req));
    return tiktok.latestExportStatus(account.userId, account.deviceId);
  });

  app.get('/tiktok/exports/:id/videos', async (req) => {
    const account = await authenticateRequest(req, { config, store });
    await limit(account.deviceId, clientIp(req));
    const requestId = (req.params as { id: string }).id;
    if (!/^\d+$/.test(requestId)) throw new ApiError('NOT_AVAILABLE');
    return { videos: await tiktok.exportVideos(account.userId, account.deviceId, requestId) };
  });

  app.get('/tiktok/exports/:id', async (req) => {
    const account = await authenticateRequest(req, { config, store });
    await limit(account.deviceId, clientIp(req));
    const requestId = (req.params as { id: string }).id;
    if (!/^\d+$/.test(requestId)) throw new ApiError('NOT_AVAILABLE');
    return tiktok.exportStatus(account.userId, requestId);
  });

  const cleanupTimer = setInterval(() => {
    store.cleanupRateLimits(new Date(Date.now() - 24 * 60 * 60_000)).catch(() =>
      console.error('[database] no se pudo limpiar rate_limits'),
    );
    store.cleanupTikTokOAuthStates(new Date()).catch(() =>
      console.error('[database] no se pudieron limpiar estados OAuth de TikTok'),
    );
    store.downgradeExpiredPremium(new Date()).catch(() =>
      console.error('[database] no se pudo degradar premium vencido'),
    );
  }, 60 * 60_000);
  cleanupTimer.unref();
  app.addHook('onClose', async () => clearInterval(cleanupTimer));

  return app;
}

/**
 * Envuelve Fastify exponiendo el `http.Server` compatible con tests existentes (`server.listen(0, ...)`).
 */
export function createApp(
  config: BackendConfig = loadConfig(),
  store: Persistence = persistence,
): Server {
  const fastify = createFastifyApp(config, store);
  const rawServer = fastify.server;
  const origListen = rawServer.listen.bind(rawServer);
  (rawServer as unknown as { listen: (...args: unknown[]) => Server }).listen = (...args: unknown[]) => {
    void fastify.ready().then(() => {
      (origListen as (...a: unknown[]) => Server)(...args);
    });
    return rawServer;
  };
  rawServer.on('close', () => {
    void fastify.close();
  });
  return rawServer;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const app = createFastifyApp(config);
  app
    .listen({ port: config.port, host: config.host })
    .then(() => console.log(`SaveClip backend (Fastify) escuchando en :${config.port}`));
  const stop = () => app.close().then(() => prisma.$disconnect().finally(() => process.exit(0)));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

export { signToken };
