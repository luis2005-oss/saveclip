import { ApiError } from './errors.ts';
import type { BackendConfig } from './types.ts';
import type { AccountRole, PlanLimitsMap } from './persistence.ts';

export function resolveEffectiveRole(
  role: AccountRole,
  premiumUntil?: Date | null,
  now = new Date(),
): AccountRole {
  if (role === 'PREMIUM' && premiumUntil && premiumUntil <= now) {
    return 'FREE';
  }
  return role;
}

export function entitlementsForRole(
  role: AccountRole,
  config: BackendConfig,
  plansConfig?: PlanLimitsMap,
  premiumUntil?: Date | null,
) {
  const effectiveRole = resolveEffectiveRole(role, premiumUntil);
  const paid = effectiveRole !== 'FREE';
  const freeLimits = plansConfig?.FREE;
  const premiumLimits = plansConfig?.PREMIUM;

  return {
    role: effectiveRole,
    platforms: paid
      ? ['youtube', 'tiktok', 'instagram', 'facebook', 'whatsapp']
      : ['youtube', 'instagram', 'facebook'],
    maxVideoHeight: paid
      ? (premiumLimits?.maxHeight ?? null)
      : (freeLimits?.maxHeight ?? config.freeMaxVideoHeight),
    maxAudioBitrate: paid
      ? (premiumLimits?.maxAudioBitrate ?? null)
      : (freeLimits?.maxAudioBitrate ?? config.freeMaxAudioBitrate),
    whatsapp: paid,
    premiumUntil: effectiveRole === 'PREMIUM' && premiumUntil ? premiumUntil.toISOString() : null,
  };
}

export function assertPlatformAllowed(role: AccountRole, platform: string) {
  if (role === 'FREE' && ['tiktok', 'whatsapp'].includes(platform)) {
    throw new ApiError('PLAN_REQUIRED');
  }
}

export function assertVideoAllowed(
  role: AccountRole,
  height: number,
  config: BackendConfig,
  plansConfig?: PlanLimitsMap,
) {
  const max =
    role === 'FREE'
      ? (plansConfig?.FREE?.maxHeight ?? config.freeMaxVideoHeight)
      : role === 'PREMIUM'
        ? (plansConfig?.PREMIUM?.maxHeight ?? null)
        : null;
  if (max !== null && height > max) {
    throw new ApiError('PLAN_REQUIRED');
  }
}

export function assertAudioAllowed(
  role: AccountRole,
  bitrate: number,
  config: BackendConfig,
  plansConfig?: PlanLimitsMap,
) {
  const max =
    role === 'FREE'
      ? (plansConfig?.FREE?.maxAudioBitrate ?? config.freeMaxAudioBitrate)
      : role === 'PREMIUM'
        ? (plansConfig?.PREMIUM?.maxAudioBitrate ?? null)
        : null;
  if (max !== null && bitrate > max) {
    throw new ApiError('PLAN_REQUIRED');
  }
}
