import * as SecureStore from 'expo-secure-store';

import { useSessionStore } from '../session.store';

const mockPost = jest.fn();

jest.mock('axios', () => ({
  create: () => ({
    post: (...args: unknown[]) => mockPost(...args),
    get: jest.fn(),
  }),
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('@/core/config/env', () => ({
  env: {
    provider: 'real',
    resolverUrl: 'https://api.example.com',
    appVersion: '0.2.0',
  },
}));

describe('session.store', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSessionStore.setState({
      status: 'loading',
      accessToken: null,
      user: null,
      entitlements: null,
      busy: false,
      error: null,
    });
  });

  it('stores refreshToken in SecureStore and keeps accessToken only in memory', async () => {
    mockPost.mockResolvedValueOnce({
      data: {
        accessToken: 'jwt-access-1',
        refreshToken: 'refresh-1',
        user: { id: 'u1', email: 'a@b.com', role: 'FREE', emailVerified: false, premiumUntil: null },
        entitlements: {
          role: 'FREE',
          platforms: ['youtube'],
          maxVideoHeight: 720,
          maxAudioBitrate: 192,
          whatsapp: false,
          premiumUntil: null,
        },
      },
    });

    const ok = await useSessionStore.getState().login('a@b.com', 'Password1234!');
    expect(ok).toBe(true);
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('saveclip.refresh-token.v1', 'refresh-1');
    expect(useSessionStore.getState().accessToken).toBe('jwt-access-1');
    expect(useSessionStore.getState().status).toBe('authenticated');
  });

  it('deduplicates concurrent refreshSession calls and clears session if refresh fails', async () => {
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValue('refresh-1');
    mockPost.mockResolvedValueOnce({
      data: {
        accessToken: 'jwt-access-2',
        refreshToken: 'refresh-2',
        user: { id: 'u1', email: 'a@b.com', role: 'FREE', emailVerified: false, premiumUntil: null },
        entitlements: {
          role: 'FREE',
          platforms: ['youtube'],
          maxVideoHeight: 720,
          maxAudioBitrate: 192,
          whatsapp: false,
          premiumUntil: null,
        },
      },
    });

    const [t1, t2] = await Promise.all([
      useSessionStore.getState().refreshSession(),
      useSessionStore.getState().refreshSession(),
    ]);

    expect(t1).toBe('jwt-access-2');
    expect(t2).toBe('jwt-access-2');
    expect(mockPost).toHaveBeenCalledTimes(1);

    // Si falla el refresh, vuelve a guest y borra el token
    mockPost.mockRejectedValueOnce(new Error('401'));
    const t3 = await useSessionStore.getState().refreshSession();
    expect(t3).toBeNull();
    expect(useSessionStore.getState().status).toBe('guest');
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('saveclip.refresh-token.v1');
  });
});
