import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { emailSchema, passwordSchema } from '../env.ts';
import { ApiError } from '../errors.ts';
import { requireAuth } from '../middleware/authGuard.ts';
import type { Persistence } from '../persistence.ts';
import { entitlementsForRole } from '../plans.ts';
import type { BackendConfig } from '../types.ts';
import type { createAuthService } from '../auth/authService.ts';

const registerBodySchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  deviceId: z.string().uuid().optional(),
});

const loginBodySchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(256),
  deviceId: z.string().uuid().optional(),
});

const refreshBodySchema = z.object({
  refreshToken: z.string().min(16).max(512),
  deviceId: z.string().uuid().optional(),
});

const logoutBodySchema = z.object({
  refreshToken: z.string().min(16).max(512),
});

const forgotBodySchema = z.object({
  email: emailSchema,
});

const resetBodySchema = z.object({
  token: z.string().min(16).max(512),
  password: passwordSchema,
});

const verifyBodySchema = z.object({
  token: z.string().min(16).max(512),
});

export function registerAuthRoutes(
  app: FastifyInstance,
  {
    config,
    store,
    authService,
    clientIp,
  }: {
    config: BackendConfig;
    store: Persistence;
    authService: ReturnType<typeof createAuthService>;
    clientIp: (req: import('fastify').FastifyRequest) => string;
  },
) {
  app.post('/v1/auth/register', async (req, reply) => {
    const body = registerBodySchema.parse(req.body);
    const result = await authService.register({
      email: body.email,
      password: body.password,
      ip: clientIp(req),
      deviceId: body.deviceId ?? null,
      userAgent: String(req.headers['user-agent'] ?? '').slice(0, 255) || null,
    });
    return reply.code(201).send(result);
  });

  app.post('/v1/auth/login', async (req, reply) => {
    const body = loginBodySchema.parse(req.body);
    const result = await authService.login({
      email: body.email,
      password: body.password,
      ip: clientIp(req),
      deviceId: body.deviceId ?? null,
      userAgent: String(req.headers['user-agent'] ?? '').slice(0, 255) || null,
    });
    return reply.code(200).send(result);
  });

  app.post('/v1/auth/refresh', async (req, reply) => {
    const body = refreshBodySchema.parse(req.body);
    const result = await authService.refresh({
      refreshToken: body.refreshToken,
      deviceId: body.deviceId ?? null,
      userAgent: String(req.headers['user-agent'] ?? '').slice(0, 255) || null,
    });
    return reply.code(200).send(result);
  });

  app.post('/v1/auth/logout', async (req, reply) => {
    const body = logoutBodySchema.parse(req.body);
    await authService.logout(body.refreshToken);
    return reply.code(200).send({ ok: true });
  });

  app.post('/v1/auth/logout-all', async (req, reply) => {
    const ctx = await requireAuth(req, { config, store });
    await authService.logoutAll(ctx.userId);
    return reply.code(200).send({ ok: true });
  });

  app.post('/v1/auth/forgot-password', async (req, reply) => {
    const body = forgotBodySchema.parse(req.body);
    await authService.requestPasswordReset(body.email, clientIp(req));
    return reply.code(200).send({
      ok: true,
      message: 'Si el correo existe, enviaremos instrucciones para restablecer tu contraseña.',
    });
  });

  app.post('/v1/auth/reset-password', async (req, reply) => {
    const body = resetBodySchema.parse(req.body);
    await authService.resetPassword(body.token, body.password);
    return reply.code(200).send({ ok: true });
  });

  app.post('/v1/auth/verify-email', async (req, reply) => {
    const body = verifyBodySchema.parse(req.body);
    await authService.verifyEmail(body.token);
    return reply.code(200).send({ ok: true });
  });

  app.post('/v1/auth/resend-verification', async (req, reply) => {
    const ctx = await requireAuth(req, { config, store });
    await authService.resendVerification(ctx.userId);
    return reply.code(200).send({ ok: true });
  });

  app.get('/v1/me', async (req, reply) => {
    const ctx = await requireAuth(req, { config, store });
    const plansConfig = await store.getPlansConfig();
    const entitlements = entitlementsForRole(ctx.role, config, plansConfig, ctx.premiumUntil);
    if (entitlements.role !== ctx.effectiveRole) {
      throw new ApiError('UNAUTHORIZED');
    }
    return reply.code(200).send({
      user: {
        id: ctx.userId,
        email: ctx.email ?? null,
        role: ctx.effectiveRole,
        emailVerified: Boolean(ctx.emailVerifiedAt),
        premiumUntil: entitlements.premiumUntil,
      },
      entitlements,
    });
  });
}
