import { randomBytes } from 'node:crypto';

import { envSchema } from './env.ts';
import type { BackendConfig } from './types.ts';

/** Toda la configuración se valida con Zod al arrancar (nunca secretos en el código). */
export function loadConfig(rawEnv: NodeJS.ProcessEnv = process.env): BackendConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración de entorno inválida: ${issues}`);
  }
  const env = parsed.data;

  if (env.NODE_ENV === 'production') {
    if (!env.APP_SECRET || env.APP_SECRET.length < 32) {
      throw new Error('APP_SECRET es obligatorio en producción (mínimo 32 caracteres).');
    }
    if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
      throw new Error('JWT_SECRET es obligatorio en producción (mínimo 32 caracteres).');
    }
    if (!env.DATABASE_URL) {
      throw new Error('DATABASE_URL es obligatorio en producción.');
    }
  }

  const appSecret = env.APP_SECRET || randomBytes(32).toString('hex');
  const jwtSecret = env.JWT_SECRET || appSecret;

  return {
    port: env.PORT,
    host: env.HOST,
    publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT}`).replace(/\/+$/, ''),
    appSecret,
    jwtSecret,
    jwtPreviousSecret: env.JWT_PREVIOUS_SECRET,
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    ytdlpBin: env.YTDLP_BIN,
    ffmpegBin: env.FFMPEG_BIN,
    resolveTimeoutMs: env.RESOLVE_TIMEOUT_MS,
    streamTimeoutMs: env.STREAM_TIMEOUT_MS,
    maxFileBytes: env.MAX_FILE_BYTES,
    maxConcurrentStreams: env.MAX_CONCURRENT_STREAMS,
    maxConcurrentResolves: env.MAX_CONCURRENT_RESOLVES,
    ratePerMinute: env.RATE_PER_MINUTE,
    freeMaxVideoHeight: env.FREE_MAX_VIDEO_HEIGHT,
    freeMaxAudioBitrate: env.FREE_MAX_AUDIO_BITRATE,
    extractorVersion: env.YTDLP_VERSION.slice(0, 64),
    clientIpHeader: env.CLIENT_IP_HEADER.toLowerCase(),
    tokenTtlSeconds: env.TOKEN_TTL_SECONDS,
    infoCacheSeconds: env.INFO_CACHE_SECONDS,
    directHosts: env.DIRECT_HOSTS.split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    emailProvider: env.EMAIL_PROVIDER,
    resendApiKey: env.RESEND_API_KEY,
    emailFrom: env.EMAIL_FROM,
    appPublicUrl: env.APP_PUBLIC_URL,
    tiktokClientKey: env.TIKTOK_CLIENT_KEY,
    tiktokClientSecret: env.TIKTOK_CLIENT_SECRET,
    tiktokRedirectUri: env.TIKTOK_REDIRECT_URI,
    tiktokPortabilityScope: env.TIKTOK_PORTABILITY_SCOPE,
  };
}
