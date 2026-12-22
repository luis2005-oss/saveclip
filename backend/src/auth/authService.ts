import { createHash, randomBytes, randomUUID } from 'node:crypto';

import type { EmailProvider } from '../email.ts';
import { ApiError } from '../errors.ts';
import { signAccessToken } from '../jwt.ts';
import { hashPassword, verifyPassword } from '../password.ts';
import type { Persistence } from '../persistence.ts';
import { entitlementsForRole, resolveEffectiveRole } from '../plans.ts';
import type { BackendConfig } from '../types.ts';
import type { createAuthRateLimiter } from './rateLimit.ts';

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 días
const VERIFY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000; // 24 h
const RESET_PASSWORD_TTL_MS = 60 * 60 * 1000; // 1 h
const GENERIC_LOGIN_ERROR = 'Correo o contraseña incorrectos.';

// Hash dummy precalculado para mantener tiempos equivalentes cuando el correo no existe.
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash() {
  if (!dummyHashPromise) dummyHashPromise = hashPassword('dummy-timing-equalization-password');
  return dummyHashPromise;
}

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function createAuthService({
  config,
  store,
  emailProvider,
  authLimiter,
}: {
  config: BackendConfig;
  store: Persistence;
  emailProvider: EmailProvider;
  authLimiter: ReturnType<typeof createAuthRateLimiter>;
}) {
  async function issueSession(
    user: { id: string; email: string | null; role: 'FREE' | 'PREMIUM' | 'ADMIN'; premiumUntil: Date | null; emailVerifiedAt: Date | null },
    { deviceId = null, userAgent = null }: { deviceId?: string | null; userAgent?: string | null },
  ) {
    const effectiveRole = resolveEffectiveRole(user.role, user.premiumUntil);
    const accessToken = await signAccessToken({ sub: user.id, role: effectiveRole }, config.jwtSecret);
    const refreshToken = generateOpaqueToken();
    const familyId = randomUUID();
    await store.createRefreshToken({
      userId: user.id,
      familyId,
      tokenHash: hashOpaqueToken(refreshToken),
      deviceId,
      userAgent,
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    });

    const plansConfig = await store.getPlansConfig();
    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        role: effectiveRole,
        emailVerified: Boolean(user.emailVerifiedAt),
        premiumUntil: effectiveRole === 'PREMIUM' && user.premiumUntil ? user.premiumUntil.toISOString() : null,
      },
      entitlements: entitlementsForRole(user.role, config, plansConfig, user.premiumUntil),
    };
  }

  async function register({
    email,
    password,
    ip,
    deviceId = null,
    userAgent = null,
  }: {
    email: string;
    password: string;
    ip: string;
    deviceId?: string | null;
    userAgent?: string | null;
  }) {
    authLimiter.checkAndRecord(`register:${ip}`, 8, 60 * 60_000);
    const existing = await store.findUserByEmail(email);
    if (existing) {
      throw new ApiError('INVALID_URL', 'No se pudo completar el registro con ese correo.');
    }

    const passwordHash = await hashPassword(password);
    const user = await store.createUser({ email, passwordHash, role: 'FREE' });

    const verifyToken = generateOpaqueToken();
    await store.createEmailToken({
      userId: user.id,
      purpose: 'VERIFY_EMAIL',
      tokenHash: hashOpaqueToken(verifyToken),
      expiresAt: new Date(Date.now() + VERIFY_EMAIL_TTL_MS),
    });
    await emailProvider.sendVerificationEmail(email, verifyToken).catch(() => {});

    return issueSession(user, { deviceId, userAgent });
  }

  async function login({
    email,
    password,
    ip,
    deviceId = null,
    userAgent = null,
  }: {
    email: string;
    password: string;
    ip: string;
    deviceId?: string | null;
    userAgent?: string | null;
  }) {
    authLimiter.assertAllowed(ip, email);
    const user = await store.findUserByEmail(email);
    const targetHash = user?.passwordHash ?? (await getDummyHash());
    const { valid, needsRehash } = await verifyPassword(password, targetHash);

    if (!user || !user.passwordHash || !valid) {
      authLimiter.recordFailure(ip, email);
      throw new ApiError('UNAUTHORIZED', GENERIC_LOGIN_ERROR);
    }
    if (user.status !== 'ACTIVE') {
      throw new ApiError('ACCOUNT_SUSPENDED');
    }

    authLimiter.reset(ip, email);
    if (needsRehash) {
      const upgraded = await hashPassword(password);
      await store.updateUserPassword(user.id, upgraded);
    }

    return issueSession(user, { deviceId, userAgent });
  }

  async function refresh({
    refreshToken,
    deviceId = null,
    userAgent = null,
  }: {
    refreshToken: string;
    deviceId?: string | null;
    userAgent?: string | null;
  }) {
    const tokenHash = hashOpaqueToken(refreshToken);
    const existing = await store.findRefreshTokenByHash(tokenHash);
    const now = new Date();

    if (!existing) {
      throw new ApiError('INVALID_TOKEN');
    }

    // Detección de robo: si se reutiliza un token ya revocado/reemplazado, se revoca toda la familia.
    if (existing.revokedAt || existing.replacedBy) {
      await store.revokeRefreshTokenFamily(existing.familyId, now);
      throw new ApiError('INVALID_TOKEN', 'Sesión revocada por seguridad. Inicia sesión de nuevo.');
    }

    if (existing.expiresAt <= now) {
      await store.revokeRefreshTokenFamily(existing.familyId, now);
      throw new ApiError('INVALID_TOKEN');
    }

    const user = await store.findUserById(existing.userId);
    if (!user || user.status !== 'ACTIVE') {
      await store.revokeRefreshTokenFamily(existing.familyId, now);
      throw new ApiError(user ? 'ACCOUNT_SUSPENDED' : 'UNAUTHORIZED');
    }

    const nextRefreshToken = generateOpaqueToken();
    const newId = randomUUID();
    await store.rotateRefreshToken({
      oldId: existing.id,
      newId,
      userId: user.id,
      familyId: existing.familyId,
      newTokenHash: hashOpaqueToken(nextRefreshToken),
      deviceId: deviceId ?? existing.deviceId,
      userAgent: userAgent ?? existing.userAgent,
      newExpiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
      now,
    });

    const effectiveRole = resolveEffectiveRole(user.role, user.premiumUntil, now);
    const accessToken = await signAccessToken({ sub: user.id, role: effectiveRole }, config.jwtSecret);
    const plansConfig = await store.getPlansConfig();

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      user: {
        id: user.id,
        email: user.email,
        role: effectiveRole,
        emailVerified: Boolean(user.emailVerifiedAt),
        premiumUntil: effectiveRole === 'PREMIUM' && user.premiumUntil ? user.premiumUntil.toISOString() : null,
      },
      entitlements: entitlementsForRole(user.role, config, plansConfig, user.premiumUntil),
    };
  }

  async function logout(refreshToken: string) {
    await store.revokeRefreshTokenByHash(hashOpaqueToken(refreshToken), new Date());
  }

  async function logoutAll(userId: string) {
    await store.revokeAllUserRefreshTokens(userId, new Date());
  }

  async function requestPasswordReset(email: string, ip: string) {
    authLimiter.checkAndRecord(`reset:${ip}`, 6, 15 * 60_000);
    const user = await store.findUserByEmail(email);
    if (!user || user.status !== 'ACTIVE') return;
    const token = generateOpaqueToken();
    await store.createEmailToken({
      userId: user.id,
      purpose: 'RESET_PASSWORD',
      tokenHash: hashOpaqueToken(token),
      expiresAt: new Date(Date.now() + RESET_PASSWORD_TTL_MS),
    });
    await emailProvider.sendPasswordResetEmail(email, token).catch(() => {});
  }

  async function resetPassword(token: string, newPassword: string) {
    const consumed = await store.consumeEmailToken({
      purpose: 'RESET_PASSWORD',
      tokenHash: hashOpaqueToken(token),
      now: new Date(),
    });
    if (!consumed) throw new ApiError('INVALID_TOKEN');
    const passwordHash = await hashPassword(newPassword);
    await store.updateUserPassword(consumed.userId, passwordHash);
    await store.revokeAllUserRefreshTokens(consumed.userId, new Date());
  }

  async function verifyEmail(token: string) {
    const now = new Date();
    const consumed = await store.consumeEmailToken({
      purpose: 'VERIFY_EMAIL',
      tokenHash: hashOpaqueToken(token),
      now,
    });
    if (!consumed) throw new ApiError('INVALID_TOKEN');
    await store.markEmailVerified(consumed.userId, now);
  }

  async function resendVerification(userId: string) {
    const user = await store.findUserById(userId);
    if (!user || !user.email || user.emailVerifiedAt) return;
    const token = generateOpaqueToken();
    await store.createEmailToken({
      userId: user.id,
      purpose: 'VERIFY_EMAIL',
      tokenHash: hashOpaqueToken(token),
      expiresAt: new Date(Date.now() + VERIFY_EMAIL_TTL_MS),
    });
    await emailProvider.sendVerificationEmail(user.email, token).catch(() => {});
  }

  return {
    register,
    login,
    refresh,
    logout,
    logoutAll,
    requestPasswordReset,
    resetPassword,
    verifyEmail,
    resendVerification,
  };
}
