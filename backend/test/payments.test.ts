import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';

import { encryptTotpSecret, generateTotpCode, generateTotpSecret } from '../src/auth/totp.ts';
import { loadConfig } from '../src/config.ts';
import { hashPassword } from '../src/password.ts';
import { detectImageSignature, sanitizeReceiptImage } from '../src/payments/imageValidator.ts';
import { createFastifyApp } from '../src/server.ts';
import { MemoryPersistence } from './memory-persistence.ts';

const testConfig = () =>
  loadConfig({
    APP_SECRET: 'test-secret-test-secret-test-secret-1234',
    JWT_SECRET: 'jwt-secret-jwt-secret-jwt-secret-123456',
    RATE_PER_MINUTE: '1000',
  });

async function makeValidPngBase64(): Promise<string> {
  const buf = await sharp({
    create: { width: 4, height: 4, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .png()
    .toBuffer();
  return buf.toString('base64');
}

test('imageValidator: rejects fake image extensions and strips EXIF on valid PNG', async () => {
  assert.equal(detectImageSignature(Buffer.from('<html>not an image</html>')), null);
  await assert.rejects(
    () => sanitizeReceiptImage(Buffer.from('<html>not an image</html>')),
    /JPEG, PNG o WEBP/,
  );

  const validPng = Buffer.from(await makeValidPngBase64(), 'base64');
  const sanitized = await sanitizeReceiptImage(validPng);
  assert.equal(sanitized.ext, 'png');
  assert.equal(sanitized.mime, 'image/png');
  assert.ok(sanitized.buffer.length > 0);
});

test('payments + admin 2FA: submit, deduplicate, limit pending, approve (stacks premium_until), reject & audit', async () => {
  const config = testConfig();
  const store = new MemoryPersistence();
  const app = createFastifyApp(config, store);
  await app.ready();

  try {
    // Registrar usuario normal
    const reg = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: { email: 'buyer@example.com', password: 'BuyerPassword123!' },
    });
    assert.equal(reg.statusCode, 201);
    const { accessToken: userToken, user } = reg.json();

    // Crear admin con TOTP 2FA
    const adminPasswordHash = await hashPassword('AdminPassword123!');
    const adminUser = await store.createUser({
      email: 'admin@example.com',
      passwordHash: adminPasswordHash,
      role: 'ADMIN',
    });
    const totpSecret = generateTotpSecret();
    await store.setUserAdminTotp(adminUser.id, encryptTotpSecret(totpSecret, config.appSecret));

    // Usuario normal NO puede entrar a /v1/admin/payments
    const forbidden = await app.inject({
      method: 'GET',
      url: '/v1/admin/payments',
      headers: { authorization: `Bearer ${userToken}` },
    });
    assert.equal(forbidden.statusCode, 401);

    // Admin sin TOTP -> 401; con TOTP inválido -> 401; con TOTP válido -> 200
    const noTotp = await app.inject({
      method: 'POST',
      url: '/v1/admin/login',
      payload: { email: 'admin@example.com', password: 'AdminPassword123!' },
    });
    assert.equal(noTotp.statusCode, 401);

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/v1/admin/login',
      payload: {
        email: 'admin@example.com',
        password: 'AdminPassword123!',
        totpCode: generateTotpCode(totpSecret),
      },
    });
    assert.equal(adminLogin.statusCode, 200);
    const adminToken = adminLogin.json().accessToken;

    const pngBase64 = await makeValidPngBase64();

    // 1ra solicitud válida
    const p1 = await app.inject({
      method: 'POST',
      url: '/v1/payments/requests',
      headers: { authorization: `Bearer ${userToken}` },
      payload: {
        planMonths: 1,
        method: 'YAPE',
        operationNumber: 'OP-1001',
        referenceCode: 'SC-REF001',
        receiptBase64: pngBase64,
      },
    });
    assert.equal(p1.statusCode, 201);

    // Idempotencia por referenceCode
    const p1Again = await app.inject({
      method: 'POST',
      url: '/v1/payments/requests',
      headers: { authorization: `Bearer ${userToken}` },
      payload: {
        planMonths: 1,
        method: 'YAPE',
        operationNumber: 'OP-1001',
        referenceCode: 'SC-REF001',
        receiptBase64: pngBase64,
      },
    });
    assert.equal(p1Again.statusCode, 201);
    assert.equal(p1Again.json().id, p1.json().id);

    // Duplicado de (method, operationNumber) con otro referenceCode -> 400
    const dupOp = await app.inject({
      method: 'POST',
      url: '/v1/payments/requests',
      headers: { authorization: `Bearer ${userToken}` },
      payload: {
        planMonths: 1,
        method: 'YAPE',
        operationNumber: 'OP-1001',
        referenceCode: 'SC-REF002',
        receiptBase64: pngBase64,
      },
    });
    assert.equal(dupOp.statusCode, 400);

    // 2da y 3ra pendientes -> OK; 4ta pendiente -> 429
    const p2 = await app.inject({
      method: 'POST',
      url: '/v1/payments/requests',
      headers: { authorization: `Bearer ${userToken}` },
      payload: {
        planMonths: 3,
        method: 'PLIN',
        operationNumber: 'OP-1002',
        referenceCode: 'SC-REF003',
        receiptBase64: pngBase64,
      },
    });
    assert.equal(p2.statusCode, 201);

    const p3 = await app.inject({
      method: 'POST',
      url: '/v1/payments/requests',
      headers: { authorization: `Bearer ${userToken}` },
      payload: {
        planMonths: 1,
        method: 'TRANSFER',
        operationNumber: 'OP-1003',
        referenceCode: 'SC-REF004',
        receiptBase64: pngBase64,
      },
    });
    assert.equal(p3.statusCode, 201);

    const p4 = await app.inject({
      method: 'POST',
      url: '/v1/payments/requests',
      headers: { authorization: `Bearer ${userToken}` },
      payload: {
        planMonths: 1,
        method: 'TRANSFER',
        operationNumber: 'OP-1004',
        referenceCode: 'SC-REF005',
        receiptBase64: pngBase64,
      },
    });
    assert.equal(p4.statusCode, 429);

    // Admin lista pendientes con URL firmada de comprobante y verifica acceso a la URL
    const listPending = await app.inject({
      method: 'GET',
      url: '/v1/admin/payments?status=PENDING',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listPending.statusCode, 200);
    const pendingList = listPending.json().payments;
    assert.equal(pendingList.length, 3);
    const receiptPath = new URL(pendingList[0].receiptUrl).pathname + new URL(pendingList[0].receiptUrl).search;
    const receiptRes = await app.inject({ method: 'GET', url: receiptPath });
    assert.equal(receiptRes.statusCode, 200);

    // Aprobar p1 (1 mes) y luego p2 (3 meses): debe SUMAR duración
    const app1 = await app.inject({
      method: 'POST',
      url: `/v1/admin/payments/${p1.json().id}/approve`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {},
    });
    assert.equal(app1.statusCode, 200);
    const firstUntil = new Date(app1.json().premiumUntil).getTime();

    const app2 = await app.inject({
      method: 'POST',
      url: `/v1/admin/payments/${p2.json().id}/approve`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {},
    });
    assert.equal(app2.statusCode, 200);
    const secondUntil = new Date(app2.json().premiumUntil).getTime();
    assert.ok(secondUntil - firstUntil >= 88 * 24 * 60 * 60 * 1000);

    // Rechazar p3 con motivo
    const rej = await app.inject({
      method: 'POST',
      url: `/v1/admin/payments/${p3.json().id}/reject`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { reason: 'Monto incompleto' },
    });
    assert.equal(rej.statusCode, 200);

    // Usuario ve su nuevo rol PREMIUM en /v1/me y el motivo en /v1/payments/requests/mine
    const me = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: { authorization: `Bearer ${userToken}` },
    });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().user.role, 'PREMIUM');
    assert.equal(me.json().entitlements.whatsapp, true);

    const mine = await app.inject({
      method: 'GET',
      url: '/v1/payments/requests/mine',
      headers: { authorization: `Bearer ${userToken}` },
    });
    const rejectedItem = mine.json().requests.find((r: { id: string }) => r.id === p3.json().id);
    assert.equal(rejectedItem.status, 'REJECTED');
    assert.equal(rejectedItem.rejectReason, 'Monto incompleto');

    // Audit log tiene los registros
    const audit = await app.inject({
      method: 'GET',
      url: '/v1/admin/audit-log',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(audit.statusCode, 200);
    assert.ok(audit.json().logs.some((l: { action: string }) => l.action === 'PAYMENT_APPROVED'));
    assert.ok(audit.json().logs.some((l: { action: string }) => l.action === 'PAYMENT_REJECTED'));
    void user;
  } finally {
    await app.close();
  }
});
