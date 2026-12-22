import { memo } from 'react';
import { Platform, View } from 'react-native';

import { platformLabel } from '@/core/config/platforms';
import { Card, Icon, IconButton, ProgressBar, SectionLabel, Text } from '@/shared/components';
import { formatBytes, formatEta, formatSpeed } from '@/shared/utils/format';

import { DownloadThumb } from './DownloadThumb';
import { downloadEngine } from '../services/downloadEngine';
import { useDownloadProgressStore } from '../store/progress.store';
import { useQueueStore } from '../store/queue.store';
import type { QueueItem } from '../store/queue.store';

const STATUS_LABEL = {
  queued: 'En espera',
  paused: 'En pausa',
  saving: 'Guardando en galería…',
};

type ActiveDownloadCardProps = {
  itemId?: string;
  item?: QueueItem;
  position?: number;
  total?: number;
};

/** Tarjeta de una descarga activa, con selectores finos de progreso y React.memo. */
export const ActiveDownloadCard = memo(function ActiveDownloadCard({
  itemId,
  item: itemProp,
  position = 1,
  total = 1,
}: ActiveDownloadCardProps) {
  const id = itemId ?? itemProp?.id ?? '';
  const storeItem = useQueueStore((s) => s.items.find((entry) => entry.id === id));
  const live = useDownloadProgressStore((s) => s.byId[id]);
  const item = storeItem ?? itemProp;

  if (!item) return null;

  const progress = live?.progress ?? item.progress;
  const speed = live?.speed ?? item.speed;
  const eta = live ? live.eta : item.eta;
  const downloading = item.status === 'downloading';
  const paused = item.status === 'paused';
  const saving = item.status === 'saving';
  const destination =
    item.mediaType === 'audio' && Platform.OS === 'ios'
      ? 'Se guardará en los archivos de SaveClip'
      : `Se guardará en el álbum ${item.albumName}`;

  return (
    <Card className="gap-4">
      <SectionLabel
        label="Cola de descarga activa"
        icon="sync"
        tone="secondary"
        right={
          <View className="rounded-full bg-surface-alt px-2.5 py-1 dark:bg-surface-alt-dark">
            <Text variant="caption" className="font-label-bold text-[10px]">
              {position} de {total}
            </Text>
          </View>
        }
      />

      <View className="flex-row gap-3">
        <DownloadThumb uri={item.thumbnail} platform={item.platform} badge={item.quality} size={76} />
        <View className="flex-1 justify-between">
          <View>
            <Text variant="heading" className="text-[15px]" numberOfLines={2}>
              {item.title}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {[
                item.mediaType === 'audio' ? 'Audio' : item.mediaType === 'image' ? 'Imagen' : 'Video',
                platformLabel(item.platform),
                item.quality,
                formatBytes(item.sizeBytes),
              ]
                .filter((x) => x && x !== '—')
                .join(' • ')}
            </Text>
          </View>
          <View className="mt-1 flex-row items-center justify-between">
            <Text variant="label" className="text-xs text-secondary-500 dark:text-secondary-500">
              {Math.round(progress * 100)}%
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {downloading ? `${formatSpeed(speed)}  ${formatEta(eta)}` : STATUS_LABEL[item.status] ?? ''}
            </Text>
          </View>
        </View>
      </View>

      <ProgressBar value={progress} tone="brand" />

      <View className="flex-row items-center justify-between">
        <View className="flex-1 flex-row items-center gap-2">
          <Icon name="folder-open" size={16} color="#FF4757" />
          <Text variant="caption" tone="muted" numberOfLines={1} className="flex-1">
            {destination}
          </Text>
        </View>
        <View className="flex-row gap-1">
          {!saving ? (
            <IconButton
              icon={paused ? 'play-arrow' : 'pause'}
              tone="ghost"
              accessibilityLabel={paused ? 'Reanudar' : 'Pausar'}
              onPress={() => (paused ? downloadEngine.resume(item.id) : downloadEngine.pause(item.id))}
            />
          ) : null}
          <IconButton
            icon="close"
            tone="ghost"
            accessibilityLabel="Cancelar descarga"
            onPress={() => downloadEngine.cancel(item.id)}
          />
        </View>
      </View>
    </Card>
  );
});
