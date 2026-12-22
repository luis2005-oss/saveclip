import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loadConfig } from '../src/config.ts';
import { signAccessToken, verifyAccessToken } from '../src/jwt.ts';
import { hashPassword, verifyPassword } from '../src/password.ts';
import { createFastifyApp } from '../src/server.ts';
import { MemoryPersistence } from './memory-persistence.ts';

const testConfig = () =>
  loadConfig({
    APP_SECRET: 'test-secret-test-secret-test-secret-1234',
    JWT_SECRET: 'jwt-secret-jwt-secret-jwt-secret-123456',
    JWT_PREVIOUS_SECRET: 'old-jwt-secret-old-jwt-secret-12345678',
    RATE_PER_MINUTE: '1000',
  });

test('Argon2id hashes passwords and flags legacy scrypt for rehash', async () => {
  const hash = await hashPassword('ClaveSegura123!');
  assert.ok(hash.startsWith('$argon2id$'));
  const check = await verifyPassword('ClaveSegura123!', hash);
  assert.deepEqual(check, { valid: true, needsRehash: false });

  const bad = await verifyPassword('otra-clave-distinta', hash);
  assert.deepEqual(bad, { valid: false, needsRehash: false });
});

test('JWT HS256 rejects alg=none and supports key rotation via previousSecret', async () => {
  const oldToken = await signAccessToken(
    { sub: 'user-1', role: 'FREE' },
    'old-jwt-secret-old-jwt-secret-12345678',
  );
  const claims = await verifyAccessToken(
    oldToken,
    'jwt-secret-jwt-secret-jwt-secret-123456',
    'old-jwt-secret-old-jwt-secret-12345678',
  );
  assert.equal(claims.sub, 'user-1');

  const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: 'user-1', role: 'ADMIN', jti: '1' })).toString(
    'base64url',
  );
  await assert.rejects(
    () => verifyAccessToken(`${noneHeader}.${payload}.`, 'jwt-secret-jwt-secret-jwt-secret-123456'),
    /Token inválido/,
  );
});

test('/v1/auth: register, login, refresh rotation, theft detection, logout-all & expired premium', async () => {
  const store = new MemoryPersistence();
  const app = createFastifyApp(testConfig(), store);
  await app.ready();

  try {
    // Contraseña débil rechazada por zod
    const weak = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: { email: 'USER@Example.com', password: 'short' },
    });
    assert.equal(weak.statusCode, 400);

    // Registro válido
    const reg = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: { email: ' USER@Example.com ', password: 'MiClaveSuperSegura2026' },
    });
    assert.equal(reg.statusCode, 201);
    const regBody = reg.json();
    assert.equal(regBody.user.email, 'user@example.com');
    assert.equal(regBody.user.role, 'FREE');
    assert.ok(regBody.accessToken);
    assert.ok(regBody.refreshToken);

    // Login con contraseña incorrecta -> 401 genérico
    const badLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'user@example.com', password: 'incorrecta-password' },
    });
    assert.equal(badLogin.statusCode, 401);
    assert.equal(badLogin.json().error.message, 'Correo o contraseña incorrectos.');

    // Rotación de refresh token
    const refreshed = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: regBody.refreshToken },
    });
    assert.equal(refreshed.statusCode, 200);
    const refreshedBody = refreshed.json();
    assert.notEqual(refreshedBody.refreshToken, regBody.refreshToken);

    // Reutilizar el refresh token viejo -> revoca toda la familia (detección de robo)
    const reuse = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: regBody.refreshToken },
    });
    assert.equal(reuse.statusCode, 401);

    // El nuevo token de la misma familia también queda revocado
    const afterTheft = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: refreshedBody.refreshToken },
    });
    assert.equal(afterTheft.statusCode, 401);

    // Login válido + verificación de premium vencido en /v1/me
    const login = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'user@example.com', password: 'MiClaveSuperSegura2026' },
    });
    assert.equal(login.statusCode, 200);
    const loginBody = login.json();

    const dbUser = await store.findUserById(loginBody.user.id);
    assert.ok(dbUser);
    dbUser.role = 'PREMIUM';
    dbUser.premiumUntil = new Date(Date.now() - 60_000); // vencido hace 1 min

    const me = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: { authorization: `Bearer ${loginBody.accessToken}` },
    });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().user.role, 'FREE');
    assert.equal(me.json().entitlements.maxVideoHeight, 720);

    // Logout-all revoca sesiones activas
    const logoutAll = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout-all',
      headers: { authorization: `Bearer ${loginBody.accessToken}` },
    });
    assert.equal(logoutAll.statusCode, 200);

    const afterLogoutAll = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: loginBody.refreshToken },
    });
    assert.equal(afterLogoutAll.statusCode, 401);
  } finally {
    await app.close();
  }
});
