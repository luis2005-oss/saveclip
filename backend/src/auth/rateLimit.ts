import { createHmac } from 'node:crypto';

import { ApiError } from '../errors.ts';

type AttemptState = {
  failures: number;
  windowStart: number;
  lockedUntil: number;
};

/**
 * Límite de intentos por IP y por correo con bloqueo temporal progresivo.
 * Almacena solo hashes HMAC (nunca correos ni IPs en claro).
 */
export function createAuthRateLimiter(secret: string) {
  const attempts = new Map<string, AttemptState>();
  const hashKey = (key: string) => createHmac('sha256', secret).update(key).digest('hex');

  function checkAndRecord(rawKey: string, maxAttempts: number, windowMs = 15 * 60_000, now = Date.now()) {
    const key = hashKey(rawKey);
    const current = attempts.get(key);

    if (current && current.lockedUntil > now) {
      const retrySec = Math.ceil((current.lockedUntil - now) / 1000);
      throw new ApiError(
        'RATE_LIMITED',
        `Demasiados intentos. Espera ${retrySec} segundos antes de volver a intentarlo.`,
      );
    }

    if (!current || now - current.windowStart > windowMs) {
      attempts.set(key, { failures: 1, windowStart: now, lockedUntil: 0 });
      return;
    }

    const nextFailures = current.failures + 1;
    let lockedUntil = 0;
    if (nextFailures >= maxAttempts) {
      // Bloqueo progresivo: 30s, 60s, 120s, máx 15 min
      const exponent = Math.min(5, nextFailures - maxAttempts);
      lockedUntil = now + 30_000 * 2 ** exponent;
    }
    attempts.set(key, { failures: nextFailures, windowStart: current.windowStart, lockedUntil });

    if (lockedUntil > now) {
      const retrySec = Math.ceil((lockedUntil - now) / 1000);
      throw new ApiError(
        'RATE_LIMITED',
        `Demasiados intentos. Espera ${retrySec} segundos antes de volver a intentarlo.`,
      );
    }
  }

  function assertAllowed(ip: string, email?: string, now = Date.now()) {
    for (const raw of [email ? `email:${email}` : null, `ip:${ip}`]) {
      if (!raw) continue;
      const state = attempts.get(hashKey(raw));
      if (state && state.lockedUntil > now) {
        const retrySec = Math.ceil((state.lockedUntil - now) / 1000);
        throw new ApiError(
          'RATE_LIMITED',
          `Demasiados intentos. Espera ${retrySec} segundos antes de volver a intentarlo.`,
        );
      }
    }
  }

  function recordFailure(ip: string, email?: string, now = Date.now()) {
    checkAndRecord(`ip:${ip}`, 12, 15 * 60_000, now);
    if (email) checkAndRecord(`email:${email}`, 5, 15 * 60_000, now);
  }

  function reset(ip: string, email?: string) {
    attempts.delete(hashKey(`ip:${ip}`));
    if (email) attempts.delete(hashKey(`email:${email}`));
  }

  return { assertAllowed, recordFailure, reset, checkAndRecord };
}
