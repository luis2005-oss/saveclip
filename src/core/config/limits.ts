/** Límites de seguridad y de uso. Cambiarlos aquí afecta a toda la app. */
export const LIMITS = {
  maxConcurrentDownloads: 2,
  maxFileBytes: 2 * 1024 * 1024 * 1024, // 2 GB por archivo
  resolveTimeoutMs: 65_000,
  resolveMaxPerMinute: 8,
  resolveMinIntervalMs: 1_500,
  downloadRetries: 2,
  retryBaseMs: 1_500,
  freeSpaceMargin: 1.15, // exige 15 % más de espacio libre que el tamaño estimado
  maxHistory: 500,
  maxUrlLength: 2048,
};

export const ALLOWED_MIME_PREFIXES = ['video/', 'audio/', 'image/'];
