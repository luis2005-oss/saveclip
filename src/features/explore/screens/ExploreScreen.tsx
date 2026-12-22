import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import {
  ImageBackground,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActiveDownloadCard,
  DownloadFlowModals,
  useDownloadFlow,
  useQueueStore,
} from '@/features/downloads';
import { checkForAppUpdate, downloadAndInstallUpdate } from '@/core/api/appUpdate';
import type { AppUpdateInfo } from '@/core/api/appUpdate';
import { env } from '@/core/config/env';
import { resolverChain } from '@/core/resolvers';
import { RecentCard, useHistoryStore } from '@/features/history';
import { Icon, ProgressBar, Screen, showToast } from '@/shared/components';
import { useSettingsStore } from '@/features/settings/store/settings.store';
import { useTheme } from '@/shared/theme';

import { AppHeader } from '../components/AppHeader';
import { CompatChips, HomeActions } from '../components/CompatChips';
import { EmberOverlay } from '../components/EmberOverlay';
import { LinkInputCard } from '../components/LinkInputCard';

/** Inicio: navegación social, buscador de enlaces, cola y descargas recientes. */
export function ExploreScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    incomingUrl?: string;
    incomingPlatform?: string;
    incomingTs?: string;
  }>();
  const handledShareRef = useRef<string | null>(null);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const queueIds = useQueueStore(useShallow((s) => s.items.map((item) => item.id)));
  const entries = useHistoryStore((s) => s.entries);
  const recentDownloadsView = useSettingsStore((s) => s.recentDownloadsView);
  const setRecentDownloadsView = useSettingsStore((s) => s.setRecentDownloadsView);
  const recent = entries.filter((e) => e.status === 'completed').slice(0, 10);
  const { begin, modalProps } = useDownloadFlow();
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);

  useEffect(() => {
    if (env.resolverUrl) {
      fetch(`${env.resolverUrl}/health`).catch(() => {});
    }
    if (env.buildNumber <= 0) return;
    void checkForAppUpdate().then((info) => {
      if (info.available) setUpdateInfo(info);
    });
  }, []);

  const startInAppUpdate = async () => {
    if (!updateInfo?.downloadUrl || updateProgress !== null) return;
    setUpdateProgress(0);
    try {
      await downloadAndInstallUpdate(updateInfo.downloadUrl, (p) => setUpdateProgress(p));
    } catch {
      showToast('No se pudo descargar la actualización.', 'error');
    } finally {
      setUpdateProgress(null);
    }
  };

  useEffect(() => {
    if (!params.incomingUrl || !params.incomingTs) return;
    if (handledShareRef.current === params.incomingTs) return;
    handledShareRef.current = params.incomingTs;
    begin({ url: params.incomingUrl, platform: params.incomingPlatform });
  }, [params.incomingUrl, params.incomingPlatform, params.incomingTs, begin]);

  const submitLink = useCallback(
    ({ url, platform }) => {
      begin({ url, platform });
    },
    [begin],
  );
  const prewarmLink = useCallback(({ url, platform }) => {
    void resolverChain.resolve({ url, platform }).catch(() => {});
  }, []);
  const recentCards = (
    <View
      className={recentDownloadsView === 'grid' ? 'flex-row flex-wrap justify-between' : 'gap-3'}
    >
      {recent.map((entry) => (
        <View key={entry.id} className={recentDownloadsView === 'grid' ? 'mb-4 w-[49%]' : 'w-full'}>
          <RecentCard
            entry={entry}
            view={recentDownloadsView}
            onPress={(e) => router.push(`/player/${e.id}`)}
          />
        </View>
      ))}
    </View>
  );

  return (
    <View className="flex-1 bg-background dark:bg-background-dark">
      <StatusBar style="light" />
      <ImageBackground
        pointerEvents="none"
        source={require('../../../../assets/home-banner.jpg')}
        resizeMode="cover"
        style={StyleSheet.absoluteFill}
      >
        <LinearGradient
          colors={['rgba(0,0,0,0.34)', 'rgba(0,0,0,0.12)', 'transparent']}
          locations={[0, 0.5, 1]}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={['transparent', 'transparent', colors.background]}
          locations={[0, 0.72, 1]}
          style={StyleSheet.absoluteFill}
        />
        <EmberOverlay />
      </ImageBackground>

      <Screen padded={false} transparent edges={[]}>
        <View style={{ paddingTop: insets.top }} className="flex-1 gap-2">
          <View className="px-5">
            <View className="items-end">
              <HomeActions />
            </View>
          </View>
          <AppHeader>
            <LinkInputCard onSubmit={submitLink} onPrewarm={prewarmLink} />
            <CompatChips />
          </AppHeader>
          {recent.length > 0 ? <View style={{ flex: 0.5 }} /> : null}

          <View style={{ flex: 1, minHeight: 0 }} className="gap-4 px-5">
            {updateInfo?.available && updateInfo.downloadUrl ? (
              <Pressable
                onPress={() => void startInAppUpdate()}
                className="gap-2 rounded-2xl border border-primary-500/40 bg-primary-500/15 px-4 py-3"
              >
                <View className="flex-row items-center justify-between">
                  <View className="flex-1 flex-row items-center gap-2">
                    <Icon name="system-update" size={20} color="#FF4757" />
                    <RNText className="font-label-bold text-xs text-white">
                      {updateProgress !== null
                        ? `Descargando actualización… ${Math.round(updateProgress * 100)}%`
                        : `Nueva versión (${updateInfo.latestTag}) disponible`}
                    </RNText>
                  </View>
                  {updateProgress === null ? (
                    <RNText className="font-label-bold text-xs text-primary-500">Actualizar →</RNText>
                  ) : null}
                </View>
                {updateProgress !== null ? <ProgressBar value={updateProgress} tone="brand" /> : null}
              </Pressable>
            ) : null}
            {queueIds.map((id, index) => (
              <ActiveDownloadCard
                key={id}
                itemId={id}
                position={index + 1}
                total={queueIds.length}
              />
            ))}

            {recent.length > 0 ? (
              <View style={{ flex: 1, minHeight: 0 }} className="gap-3">
                <View className="flex-row items-center justify-between">
                  <RNText className="font-label-bold text-[11px] uppercase tracking-widest text-white">
                    Descargas recientes
                  </RNText>
                  <View className="flex-row items-center gap-1">
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Vista de lista"
                      onPress={() => setRecentDownloadsView('list')}
                      className="h-9 w-9 items-center justify-center active:opacity-70"
                    >
                      <Icon
                        name="view-list"
                        size={22}
                        color={recentDownloadsView === 'list' ? '#FF4757' : '#FFFFFF'}
                      />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Vista de cuadrícula"
                      onPress={() => setRecentDownloadsView('grid')}
                      className="h-9 w-9 items-center justify-center active:opacity-70"
                    >
                      <Icon
                        name="grid-view"
                        size={20}
                        color={recentDownloadsView === 'grid' ? '#FF4757' : '#FFFFFF'}
                      />
                    </Pressable>
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel="Ver todo"
                      onPress={() => router.push('/downloads')}
                      className="min-h-[44px] justify-center pl-1 active:opacity-70"
                    >
                      <RNText className="font-label-bold text-xs text-white">Ver todo →</RNText>
                    </Pressable>
                  </View>
                </View>
                <ScrollView
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                  accessibilityLabel="Historial de descargas recientes"
                  style={{ flex: 1 }}
                >
                  {recentCards}
                </ScrollView>
              </View>
            ) : null}
          </View>
        </View>

        <DownloadFlowModals {...modalProps} />
      </Screen>
    </View>
  );
}
