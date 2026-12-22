# Planes y Límites de Calidad (SaveClip)

## Límites por Plan
| Plan | Resolución Máxima | Audio Máximo | Plataformas |
| :--- | :--- | :--- | :--- |
| **FREE** (o Invitado) | `720p` | `192 kbps` | YouTube, Instagram, Facebook |
| **PREMIUM** | `4K` (`4320p`) | `320 kbps` | Todas (incluye TikTok oficial y WhatsApp) |
| **ADMIN** | Sin límite | Sin límite | Todas |

## Cómo se aplican y cómo cambiarlos sin publicar la app
- Los límites viven en la tabla `plans_config` de PostgreSQL (con respaldo en `FREE_MAX_VIDEO_HEIGHT` / `FREE_MAX_AUDIO_BITRATE`).
- El servidor **siempre** lee el plan real del usuario desde PostgreSQL en `/resolve`, `/downloads`, `/download` y `/v1/me` (nunca confía únicamente en los claims del JWT).
- **Vencimiento automático:** si `role === 'PREMIUM'` y `premium_until <= ahora`, el servidor calcula `effectiveRole = 'FREE'` al instante y un job horario degrada los registros vencidos en `users`.
- En la app móvil, las calidades que superan el plan llegan marcadas en `lockedFormats` y muestran un candado; al tocarlas se abre la pantalla **Hazte Premium** (`/premium`).
