import Constants from 'expo-constants';

const DEFAULT_PROD_RESOLVER_URL = 'https://saveclip-jj3m.onrender.com';

// Expo reemplaza process.env.EXPO_PUBLIC_* en el bundle. TODO lo de aquí es PÚBLICO:
// nunca pongas claves secretas en estas variables.
const rawProvider =
  (process.env.EXPO_PUBLIC_PROVIDER ?? '').trim() ||
  String(Constants.expoConfig?.extra?.provider ?? '').trim();
const rawResolverUrl =
  (process.env.EXPO_PUBLIC_RESOLVER_URL ?? '').trim() ||
  String(Constants.expoConfig?.extra?.resolverUrl ?? '').trim();
const rawBuildNumber =
  process.env.EXPO_PUBLIC_BUILD_NUMBER ??
  (Constants.expoConfig?.extra?.buildNumber as number | string | undefined) ??
  0;

const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
const provider =
  rawProvider === 'real' ? 'real' : !isDev && !rawProvider ? 'real' : 'mock';
const resolverUrl = (rawResolverUrl || (!isDev ? DEFAULT_PROD_RESOLVER_URL : '')).replace(
  /\/+$/,
  '',
);

export const env = {
  provider,
  resolverUrl,
  appVersion: Constants.expoConfig?.version ?? '0.0.0',
  buildNumber: Number(rawBuildNumber) || 0,
};
