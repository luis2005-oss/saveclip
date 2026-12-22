// Configuración de Expo. Los íconos y el splash se agregan en /assets cuando existan.
module.exports = ({ config }) => ({
  ...config,
  name: 'SaveClip',
  slug: 'saveclip',
  scheme: 'saveclip',
  version: '0.2.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  android: {
    package: 'com.saveclip.app',
    adaptiveIcon: {
      foregroundImage: './assets/icon.png',
      backgroundColor: '#FFF5F5',
    },
    // Permisos de medios que añade expo-media-library + permiso para instalar actualizaciones APK.
    permissions: ['REQUEST_INSTALL_PACKAGES'],
  },
  ios: {
    bundleIdentifier: 'com.saveclip.app',
    supportsTablet: false,
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    [
      'expo-share-intent',
      {
        androidIntentFilters: ['text/plain'],
        disableIOS: true,
      },
    ],
    './plugins/withShortCmakePath',
    [
      'expo-media-library',
      {
        photosPermission:
          'SaveClip necesita acceso a tu galería para encontrar tus medios guardados.',
        savePhotosPermission: 'SaveClip guarda los medios que descargas en tu galería.',
        isAccessMediaLocationEnabled: false,
        granularPermissions: ['video', 'audio'],
      },
    ],
  ],
  experiments: { typedRoutes: false },
  extra: {
    // Variables públicas (todo EXPO_PUBLIC_* queda visible en el bundle: nunca poner secretos).
    provider: process.env.EXPO_PUBLIC_PROVIDER ?? 'real',
    resolverUrl: process.env.EXPO_PUBLIC_RESOLVER_URL ?? 'https://saveclip-jj3m.onrender.com',
    buildNumber: Number(process.env.EXPO_PUBLIC_BUILD_NUMBER ?? 0) || 0,
    eas: { projectId: 'f74edfa3-e5bb-433a-8c36-0085a8cd7f39' },
  },
});
