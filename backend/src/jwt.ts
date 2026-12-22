import { randomUUID } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';

import { ApiError } from './errors.ts';
import type { AccountRole } from './persistence.ts';

export interface AccessTokenClaims {
  sub: string;
  role: AccountRole;
  jti: string;
  iat: number;
  exp: number;
}

const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutos
const JWT_ALG = 'HS256';

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

/**
 * Emite un Access Token JWT corto (15 min) con algoritmo fijo HS256 y claims mínimos.
 */
export async function signAccessToken(
  payload: { sub: string; role: AccountRole },
  secret: string,
  ttlSeconds = ACCESS_TTL_SECONDS,
): Promise<string> {
  return new SignJWT({ role: payload.role })
    .setProtectedHeader({ alg: JWT_ALG, typ: 'JWT' })
    .setSubject(payload.sub)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(secretKey(secret));
}

/**
 * Verifica un JWT aceptando únicamente HS256 (rechaza "none" u otros algoritmos).
 * Soporta rotación de clave mediante `previousSecret`.
 */
export async function verifyAccessToken(
  token: string,
  secret: string,
  previousSecret?: string,
): Promise<AccessTokenClaims> {
  const secrets = previousSecret && previousSecret !== secret ? [secret, previousSecret] : [secret];
  for (const s of secrets) {
    try {
      const { payload } = await jwtVerify(token, secretKey(s), {
        algorithms: [JWT_ALG],
      });
      if (
        typeof payload.sub !== 'string' ||
        typeof payload.jti !== 'string' ||
        typeof payload.role !== 'string' ||
        !['FREE', 'PREMIUM', 'ADMIN'].includes(payload.role)
      ) {
        throw new ApiError('INVALID_TOKEN');
      }
      return {
        sub: payload.sub,
        role: payload.role as AccountRole,
        jti: payload.jti,
        iat: payload.iat ?? 0,
        exp: payload.exp ?? 0,
      };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      // Intentar con previousSecret si está configurado
    }
  }
  throw new ApiError('INVALID_TOKEN');
}
