import Constants from 'expo-constants';

// Expo reemplaza process.env.EXPO_PUBLIC_* en el bundle. TODO lo de aquí es PÚBLICO:
// nunca pongas claves secretas en estas variables.
const rawProvider = process.env.EXPO_PUBLIC_PROVIDER ?? Constants.expoConfig?.extra?.provider;
const rawResolverUrl =
  process.env.EXPO_PUBLIC_RESOLVER_URL ??
  (Constants.expoConfig?.extra?.resolverUrl as string | undefined) ??
  '';

const rawBuildNumber =
  process.env.EXPO_PUBLIC_BUILD_NUMBER ??
  (Constants.expoConfig?.extra?.buildNumber as number | string | undefined) ??
  0;

export const env = {
  provider: rawProvider === 'real' ? 'real' : 'mock', // 'mock' | 'real'
  resolverUrl: rawResolverUrl.trim().replace(/\/+$/, ''),
  appVersion: Constants.expoConfig?.version ?? '0.0.0',
  buildNumber: Number(rawBuildNumber) || 0,
};
