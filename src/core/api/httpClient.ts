import { create as createAxiosClient } from 'axios';

import { useSessionStore } from '@/features/auth/session.store';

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

const AUTH_SKIP_REFRESH = ['/v1/auth/login', '/v1/auth/register', '/v1/auth/refresh'];

export function createHttpClient(baseURL = env.resolverUrl) {
  const client = createAxiosClient({
    baseURL,
    timeout: LIMITS.resolveTimeoutMs,
    headers: { 'X-Client': `saveclip/${env.appVersion}`, Accept: 'application/json' },
    maxRedirects: 0,
  });

  client.interceptors.request.use((config) => {
    const token = useSessionStore.getState().accessToken;
    if (token && !config.headers?.Authorization) {
      config.headers = config.headers ?? {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  client.interceptors.response.use(
    (response) => response,
    async (error) => {
      const original = error?.config as
        | (Record<string, unknown> & { url?: string; _retried?: boolean; headers?: Record<string, string> })
        | undefined;
      const status = error?.response?.status;
      const url = String(original?.url ?? '');

      if (
        status === 401 &&
        original &&
        !original._retried &&
        !AUTH_SKIP_REFRESH.some((path) => url.includes(path))
      ) {
        original._retried = true;
        const nextToken = await useSessionStore.getState().refreshSession();
        if (nextToken) {
          original.headers = { ...(original.headers ?? {}), Authorization: `Bearer ${nextToken}` };
          return client.request(original);
        }
      }
      return Promise.reject(mapAxiosError(error));
    },
  );
  return client;
}
