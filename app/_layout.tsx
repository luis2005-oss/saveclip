import '../global.css';

import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import {
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
  useFonts,
} from '@expo-google-fonts/space-grotesk';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { ShareIntentProvider } from 'expo-share-intent';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'nativewind';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useStoreHydrated } from '@/core/storage';
import { useAccountStore } from '@/features/account/account.store';
import { useSessionStore } from '@/features/auth/session.store';
import { downloadEngine, useQueueStore } from '@/features/downloads';
import { useHistoryStore } from '@/features/history';
import { useOnboardingStore } from '@/features/onboarding';
import { useSettingsStore } from '@/features/settings';
import { FeedbackModalHost, ToastHost } from '@/shared/components';
import { useTheme } from '@/shared/theme';
import { useIncomingLink } from '@/features/explore/hooks/useIncomingLink';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });
  const settingsReady = useStoreHydrated(useSettingsStore);
  const onboardingReady = useStoreHydrated(useOnboardingStore);
  const queueReady = useStoreHydrated(useQueueStore);
  const historyReady = useStoreHydrated(useHistoryStore);
  const loadAccount = useAccountStore((s) => s.load);
  const bootstrapSession = useSessionStore((s) => s.bootstrap);
  const sessionStatus = useSessionStore((s) => s.status);
  const storesReady = fontsLoaded && settingsReady && onboardingReady && queueReady && historyReady;
  const ready = storesReady && sessionStatus !== 'loading';

  // Aplica la preferencia de tema guardada (system | light | dark).
  const themeMode = useSettingsStore((s) => s.themeMode);
  const { setColorScheme } = useColorScheme();
  useEffect(() => {
    setColorScheme(themeMode);
  }, [themeMode, setColorScheme]);

  useEffect(() => {
    if (!storesReady) return;
    void bootstrapSession();
  }, [storesReady, bootstrapSession]);

  useEffect(() => {
    if (!ready) return;
    SplashScreen.hideAsync();
    downloadEngine.init(); // arranca lo que haya quedado en cola
    void loadAccount();
  }, [ready, loadAccount]);

  return (
    <ShareIntentProvider>
      {ready ? (
        <GestureHandlerRootView style={{ flex: 1 }}>
          <SafeAreaProvider>
            <ThemedStack />
            <ToastHost />
            <FeedbackModalHost />
          </SafeAreaProvider>
        </GestureHandlerRootView>
      ) : null}
    </ShareIntentProvider>
  );
}

/** Separado para leer el tema ya aplicado (useTheme debe ejecutarse dentro del provider). */
function ThemedStack() {
  useIncomingLink();
  const { isDark, colors } = useTheme();
  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        id="saveclip-root"
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: 'slide_from_right',
        }}
      />
    </>
  );
}
