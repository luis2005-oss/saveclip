import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { createAuthRateLimiter } from '../auth/rateLimit.ts';
import { decryptTotpSecret, verifyTotpCode } from '../auth/totp.ts';
import { emailSchema } from '../env.ts';
import { ApiError } from '../errors.ts';
import { signAccessToken } from '../jwt.ts';
import { requireRole } from '../middleware/authGuard.ts';
import { verifyPassword } from '../password.ts';
import type { createPaymentService } from '../payments/paymentService.ts';
import type { Persistence } from '../persistence.ts';
import type { BackendConfig } from '../types.ts';

const adminLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(256),
  totpCode: z.string().trim().regex(/^\d{6}$/).optional(),
});

const rejectBodySchema = z.object({
  reason: z.string().trim().min(3, 'Indica el motivo del rechazo.').max(255),
});

const updatePlanSchema = z.object({
  role: z.enum(['FREE', 'PREMIUM']),
  days: z.number().int().min(1).max(3650).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
});

export function registerAdminRoutes(
  app: FastifyInstance,
  {
    config,
    store,
    paymentService,
    authLimiter,
    clientIp,
  }: {
    config: BackendConfig;
    store: Persistence;
    paymentService: ReturnType<typeof createPaymentService>;
    authLimiter: ReturnType<typeof createAuthRateLimiter>;
    clientIp: (req: FastifyRequest) => string;
  },
) {
  const requireAdmin = requireRole('ADMIN');

  app.post('/v1/admin/login', async (req, reply) => {
    const body = adminLoginSchema.parse(req.body);
    const ip = clientIp(req);
    authLimiter.assertAllowed(ip, body.email);

    const user = await store.findUserByEmail(body.email);
    const check = user?.passwordHash
      ? await verifyPassword(body.password, user.passwordHash)
      : { valid: false, needsRehash: false };

    if (!user || user.role !== 'ADMIN' || !check.valid) {
      authLimiter.recordFailure(ip, body.email);
      throw new ApiError('UNAUTHORIZED', 'Credenciales inválidas.');
    }
    if (user.status !== 'ACTIVE') throw new ApiError('ACCOUNT_SUSPENDED');

    if (user.totpSecretEncrypted) {
      if (!body.totpCode) {
        throw new ApiError('UNAUTHORIZED', 'Se requiere código 2FA TOTP.');
      }
      const secret = decryptTotpSecret(user.totpSecretEncrypted, config.appSecret);
      if (!verifyTotpCode(secret, body.totpCode)) {
        authLimiter.recordFailure(ip, body.email);
        throw new ApiError('UNAUTHORIZED', 'Código 2FA inválido.');
      }
    }

    authLimiter.reset(ip, body.email);
    const accessToken = await signAccessToken({ sub: user.id, role: 'ADMIN' }, config.jwtSecret);
    await store.writeAuditLog({
      actorId: user.id,
      action: 'ADMIN_LOGIN',
      target: user.id,
    });
    return reply.code(200).send({
      accessToken,
      user: { id: user.id, email: user.email, role: user.role },
    });
  });

  app.get('/v1/admin/payments', async (req) => {
    await requireAdmin(req, { config, store });
    const q = (req.query as { status?: string }).status;
    const status =
      q === 'PENDING' || q === 'APPROVED' || q === 'REJECTED' ? q : undefined;
    const payments = await paymentService.listForAdmin(status);
    return { payments };
  });

  app.post('/v1/admin/payments/:id/approve', async (req) => {
    const admin = await requireAdmin(req, { config, store });
    const { id } = req.params as { id: string };
    return paymentService.approve(id, admin.userId);
  });

  app.post('/v1/admin/payments/:id/reject', async (req) => {
    const admin = await requireAdmin(req, { config, store });
    const { id } = req.params as { id: string };
    const body = rejectBodySchema.parse(req.body);
    return paymentService.reject(id, admin.userId, body.reason);
  });

  app.get('/v1/admin/users', async (req) => {
    await requireAdmin(req, { config, store });
    const q = String((req.query as { q?: string }).q ?? '');
    const users = await store.searchUsers(q);
    return { users };
  });

  app.patch('/v1/admin/users/:id/plan', async (req) => {
    const admin = await requireAdmin(req, { config, store });
    const { id } = req.params as { id: string };
    const body = updatePlanSchema.parse(req.body);
    const now = new Date();
    const premiumUntil =
      body.role === 'PREMIUM'
        ? new Date(now.getTime() + (body.days ?? 30) * 24 * 60 * 60 * 1000)
        : null;
    const updated = await store.adminUpdateUserPlan({
      userId: id,
      adminId: admin.userId,
      role: body.role,
      premiumUntil,
      now,
    });
    if (!updated) throw new ApiError('NOT_AVAILABLE', 'Usuario no encontrado.');
    return { user: { id: updated.id, role: updated.role, premiumUntil: updated.premiumUntil } };
  });

  app.patch('/v1/admin/users/:id/status', async (req) => {
    const admin = await requireAdmin(req, { config, store });
    const { id } = req.params as { id: string };
    const body = updateStatusSchema.parse(req.body);
    const updated = await store.adminUpdateUserStatus({
      userId: id,
      adminId: admin.userId,
      status: body.status,
    });
    if (!updated) throw new ApiError('NOT_AVAILABLE', 'Usuario no encontrado.');
    return { user: { id: updated.id, status: updated.status } };
  });

  app.get('/v1/admin/audit-log', async (req) => {
    await requireAdmin(req, { config, store });
    const logs = await store.listAuditLogs(100);
    return { logs };
  });
}
