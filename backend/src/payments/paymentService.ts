import { randomBytes } from 'node:crypto';

import { ApiError } from '../errors.ts';
import type { PaymentMethod, Persistence } from '../persistence.ts';
import { sanitizeReceiptImage } from './imageValidator.ts';
import type { PaymentProvider } from './paymentProvider.ts';
import type { ReceiptStorage } from './receiptStorage.ts';

const MAX_PENDING_PER_USER = 3;
const MAX_DAILY_PER_USER = 5;

export function generateReferenceCode(): string {
  return `SC-${randomBytes(4).toString('hex').toUpperCase()}`;
}

export function createPaymentService({
  store,
  provider,
  storage,
}: {
  store: Persistence;
  provider: PaymentProvider;
  storage: ReceiptStorage;
}) {
  function getConfig() {
    return provider.getCatalog();
  }

  async function submitManualRequest({
    userId,
    planMonths,
    method,
    operationNumber,
    referenceCode,
    receiptBase64,
  }: {
    userId: string;
    planMonths: number;
    method: PaymentMethod;
    operationNumber: string;
    referenceCode?: string;
    receiptBase64: string;
  }) {
    const amountPen = provider.priceForMonths(planMonths);
    if (amountPen === null) {
      throw new ApiError('INVALID_URL', 'Plan de suscripción no válido.');
    }

    const normalizedOp = operationNumber.trim().toUpperCase();
    const refCode = (referenceCode?.trim() || generateReferenceCode()).toUpperCase();

    // Idempotencia por referenceCode del mismo usuario
    const existingByRef = await store.findPaymentRequestByReference(userId, refCode);
    if (existingByRef) return existingByRef;

    const pendingCount = await store.countPendingPaymentRequests(userId);
    if (pendingCount >= MAX_PENDING_PER_USER) {
      throw new ApiError(
        'RATE_LIMITED',
        'Ya tienes 3 solicitudes pendientes de revisión. Espera a que sean procesadas.',
      );
    }

    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const dailyCount = await store.countDailyPaymentRequests(userId, dayAgo);
    if (dailyCount >= MAX_DAILY_PER_USER) {
      throw new ApiError(
        'RATE_LIMITED',
        'Alcanzaste el límite diario de solicitudes de pago. Inténtalo mañana.',
      );
    }

    const cleanBase64 = receiptBase64.replace(/^data:image\/\w+;base64,/i, '');
    const rawBuffer = Buffer.from(cleanBase64, 'base64');
    const sanitized = await sanitizeReceiptImage(rawBuffer);
    const receiptKey = await storage.put(sanitized.buffer, sanitized.ext, sanitized.mime);

    try {
      return await store.createPaymentRequest({
        userId,
        planMonths,
        amountPen,
        method,
        operationNumber: normalizedOp,
        referenceCode: refCode,
        receiptKey,
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'P2002') {
        throw new ApiError(
          'INVALID_URL',
          'Este número de operación o código de referencia ya fue registrado.',
        );
      }
      throw error;
    }
  }

  async function listMine(userId: string) {
    return store.listUserPaymentRequests(userId);
  }

  async function listForAdmin(status?: 'PENDING' | 'APPROVED' | 'REJECTED') {
    const items = await store.listAdminPaymentRequests(status);
    return Promise.all(
      items.map(async (item) => ({
        ...item,
        receiptUrl: await storage.getSignedUrl(item.receiptKey, 300),
      })),
    );
  }

  async function approve(paymentId: string, adminId: string) {
    const result = await store.approvePaymentRequest({
      paymentId,
      adminId,
      now: new Date(),
    });
    if (!result) throw new ApiError('NOT_AVAILABLE', 'Solicitud no encontrada o ya procesada.');
    return result;
  }

  async function reject(paymentId: string, adminId: string, reason: string) {
    const result = await store.rejectPaymentRequest({
      paymentId,
      adminId,
      reason: reason.trim(),
      now: new Date(),
    });
    if (!result) throw new ApiError('NOT_AVAILABLE', 'Solicitud no encontrada o ya procesada.');
    return result;
  }

  return {
    getConfig,
    submitManualRequest,
    listMine,
    listForAdmin,
    approve,
    reject,
  };
}
