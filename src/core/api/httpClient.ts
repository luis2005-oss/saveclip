import { create as createAxiosClient } from 'axios';

import { env } from '../config/env';
import { LIMITS } from '../config/limits';
import { AppError } from './errors';

/** Traduce errores de axios a códigos tipificados (el backend responde { error: { code } }). */
function mapAxiosError(error) {
  if (error instanceof AppError) return error;
  if (error?.code === 'ERR_CANCELED' || error?.name === 'AbortError')
    return new AppError('CANCELLED', undefined, { cause: error });
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT')
    return new AppError('TIMEOUT', undefined, { cause: error });
  if (!error.response) return new AppError('NO_NETWORK', undefined, { cause: error });

  const { status, data } = error.response;
  const serverCode = data?.error?.code;
  if (serverCode) return new AppError(serverCode, undefined, { cause: error });
  if (status === 429) return new AppError('RATE_LIMITED', undefined, { cause: error });
  if (status === 404) return new AppError('NOT_AVAILABLE', undefined, { cause: error });
  if (status === 400) return new AppError('INVALID_URL', undefined, { cause: error });
  if (status >= 500) return new AppError('RESOLVER_DOWN', undefined, { cause: error });
  return new AppError('UNKNOWN', undefined, { cause: error });
}

export function createHttpClient(baseURL = env.resolverUrl) {
  const client = createAxiosClient({
    baseURL,
    timeout: LIMITS.resolveTimeoutMs,
    headers: { 'X-Client': `saveclip/${env.appVersion}`, Accept: 'application/json' },
    // El cliente nunca debe seguir redirecciones a otros dominios sin que lo sepamos.
    maxRedirects: 0,
  });
  client.interceptors.response.use(
    (response) => response,
    (error) => Promise.reject(mapAxiosError(error)),
  );
  return client;
}
