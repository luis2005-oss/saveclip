# Autenticación y Seguridad de Sesiones (SaveClip)

## Flujo de Tokens
1. **Access Token (JWT):**
   - Algoritmo fijo `HS256` (`jose`), TTL de **15 minutos**.
   - Claims mínimos: `sub` (userId), `role`, `jti`, `iat`, `exp`.
   - Rotación de claves soportada mediante `JWT_SECRET` (actual) y `JWT_PREVIOUS_SECRET` (anterior, solo verificación).
   - **En la app móvil:** se mantiene **solo en memoria** (`useSessionStore.accessToken`). Nunca se guarda en `AsyncStorage` ni en `SecureStore`.

2. **Refresh Token (Opaco + Rotación):**
   - TTL de **7 días**, 32 bytes aleatorios (`base64url`).
   - En PostgreSQL (`refresh_tokens`) se guarda únicamente su **hash SHA-256** (`token_hash`), nunca el token en claro.
   - **En la app móvil:** se guarda únicamente en `expo-secure-store` (`saveclip.refresh-token.v1`).
   - **Rotación y detección de robo:** cada uso en `POST /v1/auth/refresh` emite un nuevo token y marca el anterior como reemplazado (`revoked_at`, `replaced_by`). Si se reutiliza un token ya rotado o revocado, el backend revoca **toda la familia** (`family_id`) y devuelve `401`.

3. **Interceptor de Axios (401):**
   - [httpClient.ts](file:///d:/sc/src/core/api/httpClient.ts) adjunta `Authorization: Bearer <accessToken>` y ante un `401` ejecuta `refreshSession()` una sola vez (cola compartida para peticiones simultáneas). Si la renovación falla, cierra sesión localmente.

4. **Modo Invitado:**
   - `/resolve` admite tokens de dispositivo (`/devices/register`) en modo invitado con los mismos límites del plan **Free** (hasta `720p`, sin TikTok ni WhatsApp).
