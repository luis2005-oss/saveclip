import { Pressable, ScrollView, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { PLATFORM_LIST } from '@/core/config/platforms';
import {
  HistoryRow,
  RecentCard,
  useHistoryActions,
  useHistoryList,
  useVerifyHistory,
} from '@/features/history';
import { useSettingsStore } from '@/features/settings/store/settings.store';
import {
  Chip,
  EmptyState,
  Header,
  Icon,
  Screen,
  SearchInput,
  SectionLabel,
  Text,
} from '@/shared/components';
import type { IconName } from '@/shared/components/Icon';
import { useTheme } from '@/shared/theme';

import { ActiveDownloadCard } from '../components/ActiveDownloadCard';
import { DownloadFlowModals } from '../components/DownloadFlowModals';
import { useDownloadFlow } from '../hooks/useDownloadFlow';
import { useQueueStore } from '../store/queue.store';

const FILTERS: Array<{ id: string; name: string; icon: IconName; color?: string }> = [
  { id: 'all', name: 'Todas las plataformas', icon: 'apps' },
  ...PLATFORM_LIST.map((p) => ({
    id: p.id,
    name: p.name,
    icon: p.icon as IconName,
    color: p.color,
  })),
  { id: 'whatsapp', name: 'WhatsApp', icon: 'chat', color: '#25D366' },
];

const MEDIA_FILTERS = [
  { id: 'all', name: 'Todos' },
  { id: 'video', name: 'Videos' },
  { id: 'audio', name: 'Audio' },
  { id: 'image', name: 'Imágenes' },
];

/** Cola activa y historial con búsqueda, filtros compactos, vista lista/cuadrícula y acciones. */
export function DownloadsScreen() {
  const { colors } = useTheme();
  const itemIds = useQueueStore(useShallow((s) => s.items.map((item) => item.id)));
  const list = useHistoryList();
  const actions = useHistoryActions();
  const view = useSettingsStore((s) => s.recentDownloadsView);
  const setView = useSettingsStore((s) => s.setRecentDownloadsView);
  const { begin, modalProps } = useDownloadFlow();
  useVerifyHistory();

  const redownload = (entry) => begin({ url: entry.pageUrl, platform: entry.platform });

  return (
    <Screen scroll>
      <Header title="Descargas" subtitle="Cola e historial" />

      <View className="gap-5">
        {itemIds.map((id, index) => (
          <ActiveDownloadCard key={id} itemId={id} position={index + 1} total={itemIds.length} />
        ))}

        <View className="gap-3">
          <SectionLabel
            label={`Historial (${list.total})`}
            icon="history"
            right={
              <View className="flex-row items-center gap-1">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Vista de lista"
                  onPress={() => setView('list')}
                  className="h-9 w-9 items-center justify-center active:opacity-70"
                >
                  <Icon
                    name="view-list"
                    size={22}
                    color={view === 'list' ? '#FF4757' : colors.contentMuted}
                  />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Vista de cuadrícula"
                  onPress={() => setView('grid')}
                  className="h-9 w-9 items-center justify-center active:opacity-70"
                >
                  <Icon
                    name="grid-view"
                    size={20}
                    color={view === 'grid' ? '#FF4757' : colors.contentMuted}
                  />
                </Pressable>
                {list.total > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Limpiar todo"
                    onPress={actions.confirmClear}
                    className="min-h-[44px] justify-center pl-2"
                  >
                    <Text variant="label" className="text-xs text-primary-500 dark:text-primary-500">
                      Limpiar
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            }
          />
          <SearchInput
            value={list.query}
            onChangeText={list.setQuery}
            placeholder="Buscar en el historial"
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
            {MEDIA_FILTERS.map((f) => (
              <Chip
                key={f.id}
                label={f.name}
                selected={list.mediaType === f.id}
                onPress={() => list.setMediaType(f.id)}
              />
            ))}
          </ScrollView>
          <View className="flex-row items-center justify-between gap-2">
            {FILTERS.map((f) => (
              <Chip
                key={f.id}
                label={f.name}
                icon={f.icon}
                iconColor={f.color}
                iconOnly
                selected={list.platform === f.id}
                onPress={() => list.setPlatform(f.id)}
                className="h-10 min-h-[40px] flex-1"
              />
            ))}
          </View>

          {list.entries.length === 0 ? (
            <EmptyState
              icon="download"
              title={list.total === 0 ? 'Aún no hay descargas' : 'Sin resultados'}
              description={
                list.total === 0
                  ? 'Abre una plataforma en Explorar y guarda tu primer video o audio.'
                  : 'Prueba con otra búsqueda o filtro.'
              }
            />
          ) : view === 'grid' ? (
            <View className="flex-row flex-wrap justify-between">
              {list.entries.map((entry) => (
                <View key={entry.id} className="mb-4 w-[49%]">
                  <RecentCard entry={entry} view="grid" onPress={actions.play} />
                </View>
              ))}
            </View>
          ) : (
            list.entries.map((entry) => (
              <HistoryRow
                key={entry.id}
                entry={entry}
                onPlay={actions.play}
                onShare={actions.share}
                onRedownload={redownload}
                onRemove={actions.confirmRemove}
              />
            ))
          )}
        </View>
      </View>

      <DownloadFlowModals {...modalProps} />
    </Screen>
  );
}
