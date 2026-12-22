import { create as createAxios } from 'axios';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';

import { toAppError, userMessage } from '@/core/api/errors';
import { env } from '@/core/config/env';

const REFRESH_TOKEN_KEY = 'saveclip.refresh-token.v1';

export type SessionUser = {
  id: string;
  email: string | null;
  role: 'FREE' | 'PREMIUM' | 'ADMIN';
  emailVerified: boolean;
  premiumUntil: string | null;
};

export type SessionEntitlements = {
  role: 'FREE' | 'PREMIUM' | 'ADMIN';
  platforms: string[];
  maxVideoHeight: number | null;
  maxAudioBitrate: number | null;
  whatsapp: boolean;
  premiumUntil: string | null;
};

export type SessionStatus = 'loading' | 'guest' | 'authenticated';

interface SessionState {
  status: SessionStatus;
  accessToken: string | null; // SOLO en memoria (nunca persistido)
  user: SessionUser | null;
  entitlements: SessionEntitlements | null;
  busy: boolean;
  error: string | null;
  bootstrap: () => Promise<void>;
  register: (email: string, password: string) => Promise<boolean>;
  login: (email: string, password: string) => Promise<boolean>;
  refreshSession: () => Promise<string | null>;
  fetchMe: () => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<boolean>;
  resetPassword: (token: string, password: string) => Promise<boolean>;
  clearError: () => void;
}

const rawClient = (baseURL = env.resolverUrl) =>
  createAxios({
    baseURL,
    timeout: 15_000,
    headers: { 'X-Client': `saveclip/${env.appVersion}`, Accept: 'application/json' },
    maxRedirects: 0,
  });

let refreshInFlight: Promise<string | null> | null = null;

async function saveRefreshToken(token: string | null) {
  if (token) await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
  else await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
}

export const useSessionStore = create<SessionState>((set, get) => ({
  status: 'loading',
  accessToken: null,
  user: null,
  entitlements: null,
  busy: false,
  error: null,

  clearError: () => set({ error: null }),

  bootstrap: async () => {
    if (env.provider !== 'real' || !env.resolverUrl) {
      set({ status: 'guest', accessToken: null, user: null, entitlements: null, error: null });
      return;
    }
    try {
      const storedRefresh = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
      if (!storedRefresh) {
        set({ status: 'guest', accessToken: null, user: null, entitlements: null });
        return;
      }
      const token = await get().refreshSession();
      if (!token) {
        set({ status: 'guest', accessToken: null, user: null, entitlements: null });
      }
    } catch {
      set({ status: 'guest', accessToken: null, user: null, entitlements: null });
    }
  },

  register: async (email, password) => {
    set({ busy: true, error: null });
    try {
      const { data } = await rawClient().post('/v1/auth/register', {
        email: email.trim().toLowerCase(),
        password,
      });
      await saveRefreshToken(data.refreshToken);
      set({
        status: 'authenticated',
        accessToken: data.accessToken,
        user: data.user,
        entitlements: data.entitlements,
        busy: false,
        error: null,
      });
      return true;
    } catch (error) {
      const err = toAppError(error);
      const serverMsg = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
      set({ busy: false, error: serverMsg ?? userMessage(err.code) });
      return false;
    }
  },

  login: async (email, password) => {
    set({ busy: true, error: null });
    try {
      const { data } = await rawClient().post('/v1/auth/login', {
        email: email.trim().toLowerCase(),
        password,
      });
      await saveRefreshToken(data.refreshToken);
      set({
        status: 'authenticated',
        accessToken: data.accessToken,
        user: data.user,
        entitlements: data.entitlements,
        busy: false,
        error: null,
      });
      return true;
    } catch (error) {
      const err = toAppError(error);
      const serverMsg = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
      set({ busy: false, error: serverMsg ?? userMessage(err.code) });
      return false;
    }
  },

  refreshSession: async () => {
    if (refreshInFlight) return refreshInFlight;

    refreshInFlight = (async () => {
      try {
        const storedRefresh = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
        if (!storedRefresh || !env.resolverUrl) {
          set({ status: 'guest', accessToken: null, user: null, entitlements: null });
          return null;
        }
        const { data } = await rawClient().post('/v1/auth/refresh', {
          refreshToken: storedRefresh,
        });
        await saveRefreshToken(data.refreshToken);
        set({
          status: 'authenticated',
          accessToken: data.accessToken,
          user: data.user,
          entitlements: data.entitlements,
          error: null,
        });
        return data.accessToken as string;
      } catch {
        await saveRefreshToken(null).catch(() => {});
        set({ status: 'guest', accessToken: null, user: null, entitlements: null });
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();

    return refreshInFlight;
  },

  fetchMe: async () => {
    const token = get().accessToken;
    if (!token || !env.resolverUrl) return;
    try {
      const { data } = await rawClient().get('/v1/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      set({ user: data.user, entitlements: data.entitlements });
    } catch {
      // Silencioso; si es 401 el interceptor o refreshSession lo gestiona.
    }
  },

  logout: async () => {
    set({ busy: true });
    try {
      const storedRefresh = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
      if (storedRefresh && env.resolverUrl) {
        await rawClient().post('/v1/auth/logout', { refreshToken: storedRefresh }).catch(() => {});
      }
    } finally {
      await saveRefreshToken(null).catch(() => {});
      set({
        status: 'guest',
        accessToken: null,
        user: null,
        entitlements: null,
        busy: false,
        error: null,
      });
    }
  },

  logoutAll: async () => {
    const token = get().accessToken;
    set({ busy: true });
    try {
      if (token && env.resolverUrl) {
        await rawClient()
          .post('/v1/auth/logout-all', null, { headers: { Authorization: `Bearer ${token}` } })
          .catch(() => {});
      }
    } finally {
      await saveRefreshToken(null).catch(() => {});
      set({
        status: 'guest',
        accessToken: null,
        user: null,
        entitlements: null,
        busy: false,
        error: null,
      });
    }
  },

  requestPasswordReset: async (email) => {
    set({ busy: true, error: null });
    try {
      await rawClient().post('/v1/auth/forgot-password', { email: email.trim().toLowerCase() });
      set({ busy: false });
      return true;
    } catch (error) {
      set({ busy: false, error: userMessage(toAppError(error).code) });
      return false;
    }
  },

  resetPassword: async (token, password) => {
    set({ busy: true, error: null });
    try {
      await rawClient().post('/v1/auth/reset-password', { token: token.trim(), password });
      set({ busy: false });
      return true;
    } catch (error) {
      const err = toAppError(error);
      const serverMsg = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
      set({ busy: false, error: serverMsg ?? userMessage(err.code) });
      return false;
    }
  },
}));
