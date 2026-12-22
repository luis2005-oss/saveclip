import * as Haptics from 'expo-haptics';

import { toAppError } from '@/core/api/errors';
import { logger } from '@/core/logger';
import { useHistoryStore } from '@/features/history/store/history.store';
import { showFeedbackModal } from '@/shared/feedbackBus';

import type { QueueItem } from '../store/queue.store';

function errorMessage(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('message' in error)) return undefined;
  return String(error.message);
}

function errorCauseMessage(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('cause' in error)) return undefined;
  return errorMessage(error.cause);
}

/** Registra descargas completadas o fallidas en el historial y dispara háptica/log seguro. */
export function recordCompletedHistory(
  item: QueueItem,
  saved: { assetId: string; uri: string | null; size: number },
) {
  useHistoryStore.getState().add({
    id: item.id,
    pageUrl: item.pageUrl,
    platform: item.platform,
    mediaType: item.mediaType ?? 'video',
    title: item.title,
    thumbnail: item.thumbnail,
    duration: item.duration,
    quality: item.quality,
    status: 'completed',
    error: null,
    sizeBytes: saved.size,
    createdAt: Date.now(),
    assetId: saved.assetId,
    filePath: saved.uri,
  });
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  showFeedbackModal('Guardado');
}

export function recordFailedHistory(id: string, item: QueueItem, error: unknown) {
  const err = toAppError(error);
  useHistoryStore.getState().add({
    id,
    pageUrl: item.pageUrl,
    platform: item.platform,
    mediaType: item.mediaType ?? 'video',
    title: item.title,
    thumbnail: item.thumbnail,
    duration: item.duration,
    quality: item.quality,
    status: 'failed',
    error: err.code,
    sizeBytes: item.sizeBytes,
    createdAt: Date.now(),
    assetId: null,
    filePath: null,
  });
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
  logger.warn('download failed', err.code);
  if (__DEV__) {
    console.warn('[download] causa real:', err.code, errorMessage(error), errorCauseMessage(error));
  }
  return err;
}
