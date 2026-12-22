import type { FastifyRequest } from 'fastify';

import { ApiError } from '../errors.ts';
import { verifyAccessToken } from '../jwt.ts';
import type { Account, AccountRole, Persistence } from '../persistence.ts';
import { resolveEffectiveRole } from '../plans.ts';
import type { BackendConfig } from '../types.ts';

export type AuthContext = Account & {
  authType: 'jwt' | 'device';
  effectiveRole: AccountRole;
};

const UUID_BEARER = /^Bearer ([0-9a-f-]{36})$/i;
const JWT_BEARER = /^Bearer ([^.\s]+\.[^.\s]+\.[^.\s]+)$/;

/**
 * Autentica la petición leyendo SIEMPRE el rol/plan real desde la base de datos.
 * Soporta JWT de usuario (Fase B) y token de dispositivo invitado (solo modo FREE o legacy).
 */
export async function authenticateRequest(
  req: FastifyRequest,
  { config, store }: { config: BackendConfig; store: Persistence },
): Promise<AuthContext> {
  const header = String(req.headers.authorization ?? '');
  const jwtMatch = JWT_BEARER.exec(header);

  if (jwtMatch) {
    const claims = await verifyAccessToken(jwtMatch[1]!, config.jwtSecret, config.jwtPreviousSecret);
    const user = await store.findUserById(claims.sub);
    if (!user) throw new ApiError('UNAUTHORIZED');
    if (user.status !== 'ACTIVE') throw new ApiError('ACCOUNT_SUSPENDED');

    const effectiveRole = resolveEffectiveRole(user.role, user.premiumUntil);
    return {
      authType: 'jwt',
      userId: user.id,
      deviceId: claims.jti,
      role: user.role,
      effectiveRole,
      status: user.status,
      premiumUntil: user.premiumUntil,
      email: user.email,
      emailVerifiedAt: user.emailVerifiedAt,
    };
  }

  const deviceMatch = UUID_BEARER.exec(header);
  if (deviceMatch) {
    const account = await store.authenticate(deviceMatch[1]!);
    if (!account) throw new ApiError('UNAUTHORIZED');
    if (account.status !== 'ACTIVE') throw new ApiError('ACCOUNT_SUSPENDED');
    const effectiveRole = resolveEffectiveRole(account.role, account.premiumUntil);
    return {
      ...account,
      authType: 'device',
      effectiveRole,
    };
  }

  throw new ApiError('UNAUTHORIZED');
}

/** Exige sesión de usuario autenticado con JWT (no invitado). */
export async function requireAuth(
  req: FastifyRequest,
  deps: { config: BackendConfig; store: Persistence },
): Promise<AuthContext> {
  const ctx = await authenticateRequest(req, deps);
  if (ctx.authType !== 'jwt') {
    throw new ApiError('UNAUTHORIZED', 'Inicia sesión para continuar.');
  }
  return ctx;
}

/** Exige que el usuario autenticado tenga un rol específico en DB. */
export function requireRole(role: AccountRole) {
  return async (
    req: FastifyRequest,
    deps: { config: BackendConfig; store: Persistence },
  ): Promise<AuthContext> => {
    const ctx = await requireAuth(req, deps);
    if (ctx.effectiveRole !== role) {
      throw new ApiError('UNAUTHORIZED', 'Permisos insuficientes.');
    }
    return ctx;
  };
}
