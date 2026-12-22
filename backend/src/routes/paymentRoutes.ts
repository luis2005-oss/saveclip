import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { ApiError } from '../errors.ts';
import { requireAuth } from '../middleware/authGuard.ts';
import type { Persistence } from '../persistence.ts';
import type { createPaymentService } from '../payments/paymentService.ts';
import type { ReceiptStorage } from '../payments/receiptStorage.ts';
import type { BackendConfig } from '../types.ts';

const createPaymentRequestSchema = z.object({
  planMonths: z.union([z.literal(1), z.literal(3), z.literal(12)]),
  method: z.enum(['YAPE', 'PLIN', 'TRANSFER']),
  operationNumber: z
    .string()
    .trim()
    .min(4, 'Ingresa el número de operación.')
    .max(64)
    .regex(/^[A-Za-z0-9-]+$/, 'El número de operación solo puede tener letras, números y guiones.'),
  referenceCode: z
    .string()
    .trim()
    .max(32)
    .regex(/^SC-[A-Z0-9]{4,16}$/i)
    .optional(),
  receiptBase64: z.string().min(32).max(8 * 1024 * 1024),
});

export function registerPaymentRoutes(
  app: FastifyInstance,
  {
    config,
    store,
    paymentService,
    receiptStorage,
  }: {
    config: BackendConfig;
    store: Persistence;
    paymentService: ReturnType<typeof createPaymentService>;
    receiptStorage: ReceiptStorage;
  },
) {
  app.get('/v1/payments/config', async (req) => {
    await requireAuth(req, { config, store });
    return paymentService.getConfig();
  });

  app.post(
    '/v1/payments/requests',
    { bodyLimit: 8 * 1024 * 1024 },
    async (req, reply) => {
      const ctx = await requireAuth(req, { config, store });
      const body = createPaymentRequestSchema.parse(req.body);
      const created = await paymentService.submitManualRequest({
        userId: ctx.userId,
        planMonths: body.planMonths,
        method: body.method,
        operationNumber: body.operationNumber,
        referenceCode: body.referenceCode,
        receiptBase64: body.receiptBase64,
      });
      return reply.code(201).send(created);
    },
  );

  app.get('/v1/payments/requests/mine', async (req) => {
    const ctx = await requireAuth(req, { config, store });
    const requests = await paymentService.listMine(ctx.userId);
    return { requests };
  });

  app.get('/v1/payments/receipts/:key', async (req, reply) => {
    if (!receiptStorage.readSigned) throw new ApiError('NOT_AVAILABLE');
    const { key } = req.params as { key: string };
    const { exp = '', sig = '' } = req.query as { exp?: string; sig?: string };
    const { buffer, mime } = await receiptStorage.readSigned(key, exp, sig);
    return reply
      .header('Content-Type', mime)
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(buffer);
  });
}
