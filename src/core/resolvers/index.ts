import { env } from '../config/env';
import { LIMITS } from '../config/limits';
import { createRateLimiter } from '../api/rateLimiter';
import { createApiResolver } from './ApiResolver';
import { createMockResolver } from './MockResolver';
import { ResolverChain } from './ResolverChain';
import { createYoutubeDirectResolver } from './YoutubeDirectResolver';

export { ResolverChain } from './ResolverChain';
export * from './qualityUtils';

const limiter = createRateLimiter({
  maxPerMinute: LIMITS.resolveMaxPerMinute,
  minIntervalMs: LIMITS.resolveMinIntervalMs,
});

/**
 * En modo real toda resolución pasa por el backend para aplicar los permisos del plan.
 * Con EXPO_PUBLIC_PROVIDER=mock solo se usa el simulado.
 */
export function createResolverChain(provider = env.provider) {
  const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
  if (provider === 'mock' && isDev) return new ResolverChain([createMockResolver()], { limiter });
  return new ResolverChain([createApiResolver(), createYoutubeDirectResolver()], { limiter });
}

export const resolverChain = createResolverChain();

/** Cadena de pruebas (sin errores aleatorios ni límite) para el botón de simulación en desarrollo. */
export const devMockChain = new ResolverChain([createMockResolver({ failureRate: 0, latencyMs: 600 })]);
