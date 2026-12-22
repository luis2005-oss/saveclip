import { Pressable, ScrollView, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { PLATFORM_LIST } from '@/core/config/platforms';
import { HistoryRow, useHistoryActions, useHistoryList, useVerifyHistory } from '@/features/history';
import { Chip, EmptyState, Header, Screen, SearchInput, SectionLabel, Text } from '@/shared/components';
import type { IconName } from '@/shared/components/Icon';

import { ActiveDownloadCard } from '../components/ActiveDownloadCard';
import { DownloadFlowModals } from '../components/DownloadFlowModals';
import { useDownloadFlow } from '../hooks/useDownloadFlow';
import { useQueueStore } from '../store/queue.store';

const FILTERS: Array<{ id: string; name: string; icon?: IconName; color?: string }> = [
  { id: 'all', name: 'Todos' },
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

/** Cola activa y historial con búsqueda, filtros de medio/plataforma y acciones. */
export function DownloadsScreen() {
  const itemIds = useQueueStore(useShallow((s) => s.items.map((item) => item.id)));
  const list = useHistoryList();
  const actions = useHistoryActions();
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
              list.total > 0 ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Limpiar todo" onPress={actions.confirmClear} className="min-h-[44px] justify-center">
                  <Text variant="label" className="text-xs text-primary-500 dark:text-primary-500">
                    Limpiar todo
                  </Text>
                </Pressable>
              ) : null
            }
          />
          <SearchInput value={list.query} onChangeText={list.setQuery} placeholder="Buscar en el historial" />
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
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
            {FILTERS.map((f) => (
              <Chip
                key={f.id}
                label={f.name}
                icon={f.icon}
                iconColor={f.color}
                iconOnly={Boolean(f.icon)}
                selected={list.platform === f.id}
                onPress={() => list.setPlatform(f.id)}
              />
            ))}
          </ScrollView>

          {list.entries.length === 0 ? (
            <EmptyState
              icon="download"
              title={list.total === 0 ? 'Aún no hay descargas' : 'Sin resultados'}
              description={list.total === 0 ? 'Abre una plataforma en Explorar y guarda tu primer video o audio.' : 'Prueba con otra búsqueda o filtro.'}
            />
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
