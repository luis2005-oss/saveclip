# Pagos Manuales y Panel Admin (SaveClip)

## Flujo de Pago Manual (Yape / Plin / Transferencia)
1. El usuario autenticado abre **Hazte Premium** (`/premium`) en la app.
2. La app consulta `GET /v1/payments/config` (precios en PEN para 1, 3 y 12 meses, y cuentas/CCI desde configuración del servidor).
3. El usuario transfiere el monto exacto indicando el código de referencia único (`SC-XXXXXX`), sube la captura de pantalla y escribe el número de operación (`POST /v1/payments/requests`).
4. El backend:
   - Valida el tipo real de la imagen por firma binaria (**JPEG/PNG/WEBP**, máx. **5 MB**).
   - Re-codifica con `sharp` para eliminar metadatos EXIF.
   - Guarda la imagen con nombre aleatorio en almacenamiento privado (`Supabase Storage` privado o `LocalPrivateReceiptStorage`) accesible solo con URL firmada de corta duración (5 min).
   - Aplica anti-abuso: `UNIQUE(method, operation_number)`, máx. **3 solicitudes `PENDING`** por usuario, máx. **5 por día** e idempotencia por `referenceCode`.
5. En `/admin-web`, el administrador inicia sesión con correo + contraseña + **2FA TOTP** (`POST /v1/admin/login`).
6. Al **aprobar** (`POST /v1/admin/payments/:id/approve`), en **una sola transacción** de PostgreSQL:
   - Marca la solicitud como `APPROVED`.
   - Asigna `role = 'PREMIUM'` y `premium_until = max(ahora, premium_until actual) + meses` (si ya era Premium, el tiempo se **suma**).
   - Registra el evento en `audit_log`.
7. Al **rechazar** (`POST /v1/admin/payments/:id/reject`), guarda `reject_reason`, registra en `audit_log` y el usuario lo ve en la app.

## Crear el primer administrador (CLI)
```bash
cd backend
npx tsx src/scripts/createAdmin.ts admin@tudominio.com "TuClaveSeguraDe10+Chars"
```
El comando imprime la URI `otpauth://totp/...` para escanear en Google Authenticator / Authy.

## Extensibilidad (`PaymentProvider`)
[paymentProvider.ts](file:///d:/sc/backend/src/payments/paymentProvider.ts) define la interfaz `PaymentProvider`. Hoy implementa `ManualPaymentProvider`; para integrar Culqi, Niubiz o Mercado Pago solo hay que añadir otra implementación sin modificar `payment_requests` ni `users`.
