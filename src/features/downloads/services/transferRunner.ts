import * as FileSystem from 'expo-file-system/legacy';

import { AppError, toAppError } from '@/core/api/errors';
import { withRetry } from '@/core/api/retry';
import { ALLOWED_MIME_PREFIXES, LIMITS } from '@/core/config/limits';
import { extensionFromMime } from '@/core/security/sanitizeFilename';
import { ensureTmpDir, TMP_DIR } from '@/core/storage';

import type { QueueItem } from '../store/queue.store';

export type TransferIntent = 'pause' | 'cancel' | 'toolarge';

const isMimeAllowed = (mime: string) =>
  ALLOWED_MIME_PREFIXES.some((p) => String(mime).toLowerCase().startsWith(p));

function checkResponse(
  result: { status?: number; mimeType?: string | null } | undefined,
  mediaType: 'video' | 'audio' | 'image',
) {
  const status = result?.status ?? 0;
  const mime = result?.mimeType ?? '';
  if (__DEV__) console.warn('[download] respuesta HTTP:', status, mime);
  if (status === 429) throw new AppError('RATE_LIMITED');
  if (status >= 500) throw new AppError('RESOLVER_DOWN');
  if (status >= 400) throw new AppError('NOT_AVAILABLE');

  const expectedPrefix = `${mediaType}/`;
  if (
    mime &&
    ((!isMimeAllowed(mime) && !/octet-stream/i.test(mime)) ||
      (!String(mime).toLowerCase().startsWith(expectedPrefix) && !/octet-stream/i.test(mime)))
  ) {
    throw new AppError('NOT_AVAILABLE');
  }
}

/**
 * Ejecutor de transferencias HTTP con expo-file-system/legacy.
 * Gestiona handles activos, reanudación, pausa, cancelación y validación de respuesta.
 */
export function createTransferRunner({
  onProgress,
  onPathAssigned,
}: {
  onProgress: (
    id: string,
    event: {
      totalBytesWritten: number;
      totalBytesExpectedToWrite: number;
      fallbackSizeBytes: number | null;
      onLimitExceeded: () => void;
    },
  ) => void;
  onPathAssigned: (id: string, tmpPath: string) => void;
}) {
  const handles = new Map<string, FileSystem.DownloadResumable>();
  const intents = new Map<string, TransferIntent>();

  async function download(item: QueueItem): Promise<string | null> {
    await ensureTmpDir();
    const path = item.tmpPath ?? `${TMP_DIR}${item.id}.${item.ext ?? extensionFromMime(item.mime)}`;
    onPathAssigned(item.id, path);

    let resumeData: string | undefined =
      item.mode === 'direct' ? ((item.resumeData as unknown as string | undefined) ?? undefined) : undefined;

    await withRetry(
      async () => {
        const handle = FileSystem.createDownloadResumable(
          item.sourceUrl,
          path,
          {},
          ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
            onProgress(item.id, {
              totalBytesWritten,
              totalBytesExpectedToWrite,
              fallbackSizeBytes: item.sizeBytes,
              onLimitExceeded: () => {
                if (intents.has(item.id)) return;
                intents.set(item.id, 'toolarge');
                handles
                  .get(item.id)
                  ?.cancelAsync()
                  .catch(() => {});
              },
            });
          },
          resumeData,
        );
        handles.set(item.id, handle);
        let result;
        try {
          result = await handle.downloadAsync();
        } catch (error) {
          if (intents.has(item.id)) return;
          if (item.mode === 'direct') resumeData = handle.savable?.().resumeData ?? undefined;
          throw toAppError(error);
        }
        if (intents.has(item.id)) return;
        checkResponse(result, item.mediaType ?? 'video');
      },
      { retries: LIMITS.downloadRetries, baseMs: LIMITS.retryBaseMs },
    );

    return intents.has(item.id) ? null : path;
  }

  async function pause(id: string): Promise<QueueItem['resumeData']> {
    intents.set(id, 'pause');
    const handle = handles.get(id);
    const state = await handle?.pauseAsync();
    return ((state?.resumeData ?? handle?.savable?.().resumeData ?? null) as unknown) as QueueItem['resumeData'];
  }

  async function cancel(id: string) {
    intents.set(id, 'cancel');
    await handles.get(id)?.cancelAsync();
  }

  function getIntent(id: string): TransferIntent | undefined {
    return intents.get(id);
  }

  function cleanup(id: string) {
    handles.delete(id);
    intents.delete(id);
  }

  return { download, pause, cancel, getIntent, cleanup };
}
