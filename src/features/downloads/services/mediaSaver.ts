import { AppError } from '@/core/api/errors';
import { LIMITS } from '@/core/config/limits';
import { getMediaPermission } from '@/core/permissions';
import { devHttpHosts } from '@/core/resolvers/ApiResolver';
import { validateDownloadUrl } from '@/core/security/validateUrl';
import {
  deleteQuiet,
  fileExists,
  fileSize,
  freeSpace,
  saveDownloadedMedia,
  saveMediaToDocuments,
} from '@/core/storage';

import type { QueueItem } from '../store/queue.store';

/** Valida URL, permisos y espacio libre en paralelo antes de iniciar la transferencia. */
export async function runPreflight(item: QueueItem): Promise<void> {
  validateDownloadUrl(item.sourceUrl, { allowHttpHosts: devHttpHosts() });
  const [permission, free] = await Promise.all([
    getMediaPermission(),
    item.sizeBytes ? freeSpace() : Promise.resolve(Number.MAX_SAFE_INTEGER),
  ]);
  if (permission !== 'granted') throw new AppError('PERMISSION_DENIED');
  if (item.sizeBytes && free < item.sizeBytes * LIMITS.freeSpaceMargin) {
    throw new AppError('NO_SPACE');
  }
}

/** Verifica integridad del archivo temporal, lo guarda en la galería y limpia el temporal. */
export async function verifyAndSaveMedia(
  item: QueueItem,
  path: string,
): Promise<{ assetId: string; uri: string | null; size: number }> {
  const size = await fileSize(path);
  if (size === 0) throw new AppError('NOT_AVAILABLE');
  if (size > LIMITS.maxFileBytes) throw new AppError('FILE_TOO_LARGE');

  let saved: { assetId: string | null; uri: string | null };
  try {
    saved = await saveDownloadedMedia(path, item.albumName, {
      id: item.id,
      title: item.title,
      mime: item.mime,
      mediaType: item.mediaType ?? 'video',
    });
  } catch (error) {
    if (error instanceof AppError && error.code === 'PERMISSION_DENIED') throw error;
    if (typeof saveMediaToDocuments !== 'function') throw error;
    saved = await saveMediaToDocuments(path, item.id, item.title, item.mime);
  }

  const shouldVerifyFile =
    Boolean(saved.uri) &&
    saved.uri!.startsWith('file://') &&
    typeof fileExists === 'function';
  const playable = Boolean(saved.uri) && (!shouldVerifyFile || (await fileExists(saved.uri)));
  if (!playable && typeof saveMediaToDocuments === 'function') {
    const localCopy = await saveMediaToDocuments(path, item.id, item.title, item.mime);
    saved = { assetId: saved.assetId, uri: localCopy.uri };
  }

  await deleteQuiet(path);
  return { assetId: saved.assetId ?? '', uri: saved.uri, size };
}
