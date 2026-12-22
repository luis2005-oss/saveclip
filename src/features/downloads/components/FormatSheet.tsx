import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { userMessage } from '@/core/api/errors';
import type { AppError } from '@/core/api/errors';
import { qualityLabel, pickFormat, sortFormats } from '@/core/resolvers';
import type {
  LockedResolverFormat,
  ResolverFormat,
  ResolverResult,
} from '@/core/resolvers/ResolverChain';
import { useSettingsStore } from '@/features/settings/store/settings.store';
import { EmptyState, GradientButton, Icon, Text } from '@/shared/components';
import { formatBytes, formatDuration } from '@/shared/utils/format';
import { cn } from '@/shared/utils/cn';

import { DownloadThumb } from './DownloadThumb';

type FormatOption =
  | (ResolverFormat & { locked: false })
  | (LockedResolverFormat & { locked: true });

/** Hoja inferior: vista previa del video + selector de calidad (360p, 480p, 720p, 1080p, 4K...). */
type FormatSheetProps = {
  visible: boolean;
  status: 'idle' | 'loading' | 'ready' | 'error';
  info: ResolverResult | null;
  error: AppError | null;
  onClose: () => void;
  onRetry: () => void;
  onDownload: (format: ResolverFormat) => void;
};

export function FormatSheet({
  visible,
  status,
  info,
  error,
  onClose,
  onRetry,
  onDownload,
}: FormatSheetProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const defaultQuality = useSettingsStore((s) => s.defaultQuality);
  const formats = useMemo<FormatOption[]>(
    () =>
      info
        ? sortFormats([
            ...info.formats.map((format) => ({ ...format, locked: false as const })),
            ...(info.lockedFormats ?? []).map((format) => ({ ...format, locked: true as const })),
          ])
        : [],
    [info],
  );
  const [mediaType, setMediaType] = useState<'video' | 'audio' | 'image'>('video');
  const hasImages = useMemo(
    () => formats.some((format) => format.mediaType === 'image'),
    [formats],
  );
  const tabs = useMemo(
    () => (hasImages ? (['video', 'audio', 'image'] as const) : (['video', 'audio'] as const)),
    [hasImages],
  );
  const visibleFormats = useMemo(
    () => formats.filter((format) => format.mediaType === mediaType),
    [formats, mediaType],
  );
  const downloadableFormats = useMemo(
    () =>
      visibleFormats.filter(
        (format): format is ResolverFormat & { locked: false } => !format.locked,
      ),
    [visibleFormats],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!info) return;
    const hasVideo = formats.some((f) => f.mediaType === 'video');
    if (!hasVideo && formats.some((f) => f.mediaType === 'image')) {
      setMediaType('image');
    } else {
      setMediaType('video');
    }
  }, [info, formats]);

  useEffect(() => {
    if (downloadableFormats.length) {
      // Recompute the preferred format when the available formats or preference changes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedId(
        pickFormat(
          downloadableFormats,
          mediaType === 'video' ? defaultQuality : 'best',
        )?.id ?? downloadableFormats[0]?.id ?? null,
      );
    } else {
      setSelectedId(null);
    }
  }, [downloadableFormats, defaultQuality, mediaType]);

  const selected = downloadableFormats.find((f) => f.id === selectedId) ?? null;
  const closeSheet = () => {
    setMediaType('video');
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={closeSheet}
      statusBarTranslucent
    >
      <Pressable accessibilityLabel="Cerrar" className="flex-1 bg-black/60" onPress={closeSheet} />
      <View
        style={{ paddingBottom: Math.max(insets.bottom, 16) }}
        className="rounded-t-3xl border-t border-outline bg-surface px-5 pt-3 dark:border-outline-dark dark:bg-surface-dark"
      >
        <View className="mb-3 h-1 w-10 self-center rounded-full bg-outline dark:bg-outline-dark" />

        {status === 'loading' || status === 'idle' ? (
          <View className="items-center gap-3 py-12">
            <ActivityIndicator size="large" color="#FF4757" />
            <Text tone="muted">Analizando el video…</Text>
          </View>
        ) : null}

        {status === 'error' ? (
          <EmptyState
            icon="error-outline"
            tone="error"
            title="No se pudo preparar el video"
            description={userMessage(error?.code)}
            actionLabel="Reintentar"
            onAction={onRetry}
          />
        ) : null}

        {status === 'ready' && info ? (
          <View className="gap-4">
            <View className="flex-row rounded-2xl bg-background p-1 dark:bg-background-dark">
              {tabs.map((type) => {
                const active = mediaType === type;
                const label = type === 'video' ? 'Video' : type === 'audio' ? 'Audio' : 'Imagen';
                return (
                  <Pressable
                    key={type}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Formatos de ${label.toLowerCase()}`}
                    onPress={() => setMediaType(type)}
                    className={cn(
                      'min-h-11 flex-1 items-center justify-center rounded-xl',
                      active && 'bg-primary-500',
                    )}
                  >
                    <Text
                      variant="label"
                      className={cn(active && 'text-white dark:text-white')}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View className="flex-row gap-3">
              {info.thumbnail ? (
                <Image
                  source={{ uri: info.thumbnail }}
                  style={{ width: 96, height: 96, borderRadius: 14 }}
                  contentFit="cover"
                />
              ) : (
                <DownloadThumb colors={['#FF7A45', '#7B2FF7']} size={96} radius={14} />
              )}
              <View className="flex-1 justify-center gap-1">
                <Text variant="heading" numberOfLines={3}>
                  {info.title}
                </Text>
                <Text variant="caption" tone="muted">
                  {[
                    formatDuration(info.duration),
                    `${visibleFormats.length} ${mediaType === 'video' ? 'calidades' : mediaType === 'audio' ? 'formatos' : 'imágenes'}`,
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </Text>
              </View>
            </View>

            <View className="gap-3">
              <Text variant="label" tone="muted" className="text-[11px] uppercase tracking-widest">
                {mediaType === 'video'
                  ? 'Resolución'
                  : mediaType === 'audio'
                    ? 'Formato y calidad'
                    : 'Imágenes disponibles'}
              </Text>
              {visibleFormats.length > 0 ? (
                <ScrollView style={{ maxHeight: 220 }} showsVerticalScrollIndicator={false}>
                  <View className="flex-row flex-wrap gap-2">
                    {visibleFormats.map((format) => {
                      const active = format.id === selectedId;
                      return (
                        <Pressable
                          key={format.id}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          accessibilityLabel={
                            format.locked
                              ? `${format.quality ?? qualityLabel(format.height)}, requiere Premium`
                              : `${format.quality ?? qualityLabel(format.height)}, ${formatBytes(format.sizeBytes)}`
                          }
                          onPress={() => {
                            if (format.locked) {
                              closeSheet();
                              router.push('/premium');
                              return;
                            }
                            setSelectedId(format.id);
                          }}
                          className={cn(
                            'min-h-[52px] min-w-[30%] items-center justify-center rounded-2xl border px-3 py-2',
                            format.locked
                              ? 'border-outline bg-background dark:border-outline-dark dark:bg-background-dark'
                              : active
                              ? 'border-primary-500 bg-primary-500/15'
                              : 'border-outline bg-background dark:border-outline-dark dark:bg-background-dark',
                          )}
                        >
                          {format.locked ? (
                            <View className="absolute -right-1 -top-2 z-10 flex-row items-center gap-0.5 rounded-full bg-primary-500 px-1.5 py-0.5">
                              <Icon name="lock" size={11} color="#FFFFFF" />
                              <Text className="font-label-bold text-[9px] text-white dark:text-white">
                                Premium
                              </Text>
                            </View>
                          ) : null}
                          <Text
                            variant="label"
                            className={cn(
                              'text-base',
                              active && 'text-primary-500 dark:text-primary-500',
                              format.locked && 'text-content-muted dark:text-content-muted-dark',
                            )}
                          >
                            {format.mediaType === 'audio'
                              ? format.ext?.toUpperCase()
                              : format.mediaType === 'image'
                                ? format.quality
                                : format.quality ?? qualityLabel(format.height)}
                          </Text>
                          <Text variant="caption" tone="muted" className="text-[11px]">
                            {format.mediaType === 'audio' && format.bitrate
                              ? `${format.bitrate} kbps · ${formatBytes(format.sizeBytes)}`
                              : formatBytes(format.sizeBytes)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </ScrollView>
              ) : (
                <Text variant="caption" tone="muted">
                  {mediaType === 'audio'
                    ? 'No se encontró una pista de audio disponible.'
                    : mediaType === 'image'
                      ? 'No se encontraron imágenes disponibles.'
                      : 'No hay resoluciones de video disponibles.'}
                </Text>
              )}
            </View>

            {selected && selected.mediaType === 'video' && !selected.hasAudio ? (
              <View className="flex-row items-center gap-2">
                <Icon name="volume-off" size={16} color="#FFA502" />
                <Text variant="caption" tone="muted" className="flex-1">
                  Este formato podría guardarse sin audio.
                </Text>
              </View>
            ) : null}

            <GradientButton
              label={
                selected
                  ? `Descargar ${selected.quality ?? qualityLabel(selected.height)}`
                  : visibleFormats.some((format) => format.locked)
                    ? 'Disponible para Premium'
                    : 'Descargar'
              }
              icon="file-download"
              disabled={!selected}
              onPress={() => selected && onDownload(selected)}
            />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
