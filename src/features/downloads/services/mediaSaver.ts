import { AppError } from '@/core/api/errors';
import { LIMITS } from '@/core/config/limits';
import { getMediaPermission } from '@/core/permissions';
import { devHttpHosts } from '@/core/resolvers/ApiResolver';
import { validateDownloadUrl } from '@/core/security/validateUrl';
import { deleteQuiet, fileSize, freeSpace, saveDownloadedMedia } from '@/core/storage';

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

  const saved = await saveDownloadedMedia(path, item.albumName, {
    id: item.id,
    title: item.title,
    mime: item.mime,
    mediaType: item.mediaType ?? 'video',
  });
  await deleteQuiet(path);
  return { assetId: saved.assetId, uri: saved.uri, size };
}
