import { AppError, ErrorCode, toAppError } from '../api/errors';
import type { AppErrorCode } from '../api/errors';

export type ResolverContext = {
  url?: string;
  platform?: string;
  sniffed?: unknown[];
  signal?: AbortSignal;
};
export type ResolverFormat = {
  id: string;
  mediaType: 'video' | 'audio' | 'image';
  height?: number | null;
  bitrate?: number | null;
  quality?: string;
  sizeBytes?: number | null;
  mime: string;
  ext?: string | null;
  hasAudio: boolean;
  url: string;
  mode: 'direct' | 'proxy';
};
export type LockedResolverFormat = {
  id: string;
  mediaType: 'video' | 'audio' | 'image';
  height?: number | null;
  bitrate?: number | null;
  quality: string;
  sizeBytes?: number | null;
  ext?: string | null;
};
export type ResolverResult = {
  id: string;
  platform: string;
  title: string;
  thumbnail?: string | null;
  duration?: number | null;
  formats: ResolverFormat[];
  lockedFormats?: LockedResolverFormat[];
};
type Resolver = {
  name: string;
  canHandle: (ctx: ResolverContext) => boolean;
  resolve: (ctx: ResolverContext) => Promise<ResolverResult>;
};
type ResolverLimiter = { check: () => void };

/** Con estos errores no tiene sentido probar otro resolver: el contenido no se puede obtener. */
const FINAL_CODES: ReadonlySet<AppErrorCode> = new Set([
  ErrorCode.INVALID_URL,
  ErrorCode.PRIVATE_CONTENT,
  ErrorCode.DRM_PROTECTED,
  ErrorCode.RATE_LIMITED,
  ErrorCode.UNAUTHORIZED,
  ErrorCode.PLAN_REQUIRED,
  ErrorCode.ACCOUNT_SUSPENDED,
  ErrorCode.CANCELLED,
]);

/**
 * Cadena de estrategias. Cada resolver implementa:
 *   name: string
 *   canHandle(ctx): boolean
 *   resolve(ctx): Promise<{ id, platform, title, thumbnail, duration, formats[], lockedFormats?[] }>
 * `ctx` = { url, platform, sniffed?: [] }. La UI solo conoce la cadena, nunca a un resolver concreto.
 */
export class ResolverChain {
  private readonly resolvers: Resolver[];
  private readonly limiter?: ResolverLimiter;

  constructor(resolvers: Resolver[], { limiter }: { limiter?: ResolverLimiter } = {}) {
    this.resolvers = resolvers;
    this.limiter = limiter;
  }

  async resolve(ctx: ResolverContext): Promise<ResolverResult & { resolver: string }> {
    const candidates = this.resolvers.filter((r) => r.canHandle(ctx));
    if (candidates.length === 0) throw new AppError('UNSUPPORTED_PLATFORM');

    this.limiter?.check();

    let lastError: AppError | null = null;
    for (const resolver of candidates) {
      try {
        const result = await resolver.resolve(ctx);
        if (result?.formats?.length > 0 || Boolean(result?.lockedFormats?.length))
          return { ...result, resolver: resolver.name };
        lastError = new AppError('NOT_AVAILABLE');
      } catch (error) {
        lastError = toAppError(error);
        if (FINAL_CODES.has(lastError.code)) throw lastError;
      }
    }
    throw lastError ?? new AppError('NOT_AVAILABLE');
  }
}
