# Esquema de Base de Datos (PostgreSQL + Prisma)

Definido en [schema.prisma](file:///d:/sc/backend/prisma/schema.prisma) con migraciones SQL en `backend/prisma/migrations/`.

## Tablas principales
- **`users`**: `id (uuid)`, `email (unique lowercase)`, `password_hash` (Argon2id), `role` (`FREE | PREMIUM | ADMIN`), `premium_until (timestamptz)`, `status` (`ACTIVE | SUSPENDED`), `email_verified_at`, `totp_secret_encrypted`, `created_at`.
- **`refresh_tokens`**: `id`, `user_id`, `family_id`, `token_hash (char 64 unique)`, `device_id`, `user_agent`, `created_at`, `expires_at`, `revoked_at`, `replaced_by`.
- **`email_tokens`**: `id`, `user_id`, `purpose` (`VERIFY_EMAIL | RESET_PASSWORD`), `token_hash (char 64 unique)`, `expires_at`, `used_at`, `created_at`.
- **`devices`**: `id`, `user_id`, `auth_token_hash`, `app_version`, `platform`, `last_seen_at`.
- **`plans_config`**: `plan (PK)`, `max_height`, `max_audio_bitrate`, `updated_at`.
- **`payment_requests`** (preparada para Fase C): `id`, `user_id`, `plan_months`, `amount_pen`, `method` (`YAPE | PLIN | TRANSFER`), `operation_number`, `reference_code (unique)`, `receipt_key`, `status` (`PENDING | APPROVED | REJECTED`), `reject_reason`, `reviewed_by`, `reviewed_at`, `created_at`, con `UNIQUE(method, operation_number)`.
- **`audit_log`**: `id`, `actor_id`, `action`, `target`, `meta (jsonb)`, `created_at`.
