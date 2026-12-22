import { memo } from 'react';
import { View } from 'react-native';

import { platformLabel } from '@/core/config/platforms';
import { userMessage } from '@/core/api/errors';
import { DownloadThumb } from '@/features/downloads/components/DownloadThumb';
import { Card, IconButton, Text } from '@/shared/components';
import { formatBytes, formatDate } from '@/shared/utils/format';

import type { HistoryEntry } from '../store/history.store';

type HistoryRowProps = {
  entry: HistoryEntry;
  onPlay: (entry: HistoryEntry) => void;
  onShare: (entry: HistoryEntry) => void;
  onRedownload: (entry: HistoryEntry) => void;
  onRemove: (entry: HistoryEntry) => void;
};

const STATUS = {
  completed: { label: 'Completado', color: '#2ED573' },
  failed: { label: 'Fallido', color: '#FF6B6B' },
  missing: { label: 'Archivo no encontrado', color: '#FFA502' },
};

/** Fila del historial: miniatura, datos, estado y acciones según el estado. */
export const HistoryRow = memo(function HistoryRow({
  entry,
  onPlay,
  onShare,
  onRedownload,
  onRemove,
}: HistoryRowProps) {
  const status = STATUS[entry.status] ?? STATUS.failed;
  const mediaType = entry.mediaType ?? 'video';
  const mediaTypeLabel = mediaType === 'audio' ? 'Audio' : mediaType === 'image' ? 'Imagen' : 'Video';
  const meta = [mediaTypeLabel, platformLabel(entry.platform), entry.quality, formatBytes(entry.sizeBytes), formatDate(entry.createdAt)]
    .filter((x) => x && x !== '—')
    .join(' • ');

  return (
    <Card className="gap-3 rounded-2xl p-3">
      <View className="flex-row gap-3">
        <DownloadThumb
          uri={entry.thumbnail}
          platform={entry.platform}
          icon={mediaType === 'audio' ? 'audiotrack' : mediaType === 'image' ? 'image' : 'movie'}
          size={64}
          radius={12}
        />
        <View className="flex-1 justify-center gap-1">
          <Text variant="heading" className="text-[14px]" numberOfLines={2}>
            {entry.title}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {meta}
          </Text>
          <View className="flex-row items-center gap-1.5">
            <View style={{ backgroundColor: status.color }} className="h-2 w-2 rounded-full" />
            <Text variant="caption" style={{ color: status.color }} numberOfLines={1} className="flex-1">
              {entry.status === 'failed' && entry.error ? userMessage(entry.error) : status.label}
            </Text>
          </View>
        </View>
      </View>

      <View className="flex-row justify-end">
        {entry.status === 'completed' ? (
          <>
            <IconButton icon="play-arrow" tone="ghost" accessibilityLabel="Reproducir" onPress={() => onPlay(entry)} />
            <IconButton icon="share" tone="ghost" accessibilityLabel="Compartir" onPress={() => onShare(entry)} />
          </>
        ) : null}
        {entry.pageUrl && entry.status !== 'completed' ? (
          <IconButton icon="refresh" tone="ghost" accessibilityLabel="Volver a descargar" onPress={() => onRedownload(entry)} />
        ) : null}
        <IconButton icon="delete-outline" tone="ghost" accessibilityLabel="Eliminar" onPress={() => onRemove(entry)} />
      </View>
    </Card>
  );
});
