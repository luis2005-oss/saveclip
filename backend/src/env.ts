import { z } from 'zod';

const optionalNonEmpty = z.string().trim().optional().default('');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  PUBLIC_URL: optionalNonEmpty,
  DATABASE_URL: optionalNonEmpty,
  APP_SECRET: optionalNonEmpty,
  JWT_SECRET: optionalNonEmpty,
  JWT_PREVIOUS_SECRET: optionalNonEmpty,
  CORS_ORIGINS: optionalNonEmpty,
  YTDLP_BIN: z.string().trim().min(1).default('yt-dlp'),
  FFMPEG_BIN: z.string().trim().min(1).default('ffmpeg'),
  RESOLVE_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  STREAM_TIMEOUT_MS: z.coerce.number().int().positive().default(30 * 60_000),
  MAX_FILE_BYTES: z.coerce.number().int().positive().default(2 * 1024 ** 3),
  MAX_CONCURRENT_STREAMS: z.coerce.number().int().positive().default(2),
  MAX_CONCURRENT_RESOLVES: z.coerce.number().int().positive().default(3),
  RATE_PER_MINUTE: z.coerce.number().int().positive().default(20),
  FREE_MAX_VIDEO_HEIGHT: z.coerce.number().int().positive().default(720),
  FREE_MAX_AUDIO_BITRATE: z.coerce.number().int().positive().default(192),
  YTDLP_VERSION: z.string().trim().max(64).default('unknown'),
  CLIENT_IP_HEADER: optionalNonEmpty,
  TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  INFO_CACHE_SECONDS: z.coerce.number().int().nonnegative().default(300),
  DIRECT_HOSTS: z.string().default('fbcdn.net,cdninstagram.com'),
  EMAIL_PROVIDER: z.enum(['console', 'resend']).default('console'),
  RESEND_API_KEY: optionalNonEmpty,
  EMAIL_FROM: z.string().default('SaveClip <no-reply@saveclip.app>'),
  APP_PUBLIC_URL: z.string().default('saveclip://auth'),
  TIKTOK_CLIENT_KEY: optionalNonEmpty,
  TIKTOK_CLIENT_SECRET: optionalNonEmpty,
  TIKTOK_REDIRECT_URI: optionalNonEmpty,
  TIKTOK_PORTABILITY_SCOPE: z
    .enum(['portability.postsandprofile.single', 'portability.postsandprofile.ongoing'])
    .default('portability.postsandprofile.ongoing'),
});

/**
 * Reglas estrictas de contraseña: mín. 10, máx. 128, rechaza contraseñas comunes.
 */
const COMMON_PASSWORDS = new Set([
  '1234567890',
  '12345678901',
  '123456789012',
  'password123',
  'password1234',
  'qwerty12345',
  'admin123456',
  'letmein1234',
  'welcome1234',
  'contraseña1',
  'saveclip123',
]);

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Correo electrónico inválido.')
  .max(254);

export const passwordSchema = z
  .string()
  .min(10, 'La contraseña debe tener al menos 10 caracteres.')
  .max(128, 'La contraseña no puede superar los 128 caracteres.')
  .refine((val) => !COMMON_PASSWORDS.has(val.toLowerCase()), {
    message: 'Esa contraseña es demasiado común. Elige una más segura.',
  });
