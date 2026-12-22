import { beginDownloadActivity, finishDownloadActivityQuietly } from '@/core/api/downloadActivity';
import { AppError, toAppError } from '@/core/api/errors';
import { ALLOWED_MIME_PREFIXES, LIMITS } from '@/core/config/limits';
import { logger } from '@/core/logger';
import { devHttpHosts } from '@/core/resolvers/ApiResolver';
import { extensionFromMime } from '@/core/security/sanitizeFilename';
import { validateDownloadUrl } from '@/core/security/validateUrl';
import { deleteQuiet } from '@/core/storage';

import { useQueueStore } from '../store/queue.store';
import type { QueueItem } from '../store/queue.store';
import { recordCompletedHistory, recordFailedHistory } from './historyRecorder';
import { runPreflight, verifyAndSaveMedia } from './mediaSaver';
import { createProgressEmitter } from './progressEmitter';
import { nextToStart } from './queuePolicy';
import { createTransferRunner } from './transferRunner';

const queue = () => useQueueStore.getState();
const isMimeAllowed = (mime: string) =>
  ALLOWED_MIME_PREFIXES.some((p) => String(mime).toLowerCase().startsWith(p));

/**
 * Planificador de cola FIFO y coordinador del ciclo de vida de cada descarga.
 */
export function createQueueScheduler() {
  const running = new Set<string>();
  const progress = createProgressEmitter();
  const transfer = createTransferRunner({
    onProgress: (id, event) => progress.emit(id, event),
    onPathAssigned: (id, tmpPath) => queue().update(id, { tmpPath }),
  });

  const find = (id: string): QueueItem | undefined => queue().items.find((i) => i.id === id);

  function enqueue({ pageUrl, info, format, albumName, tiktokGrant = null }) {
    validateDownloadUrl(format.url, { allowHttpHosts: devHttpHosts() });
    if (!isMimeAllowed(format.mime)) throw new AppError('UNSUPPORTED_STREAM');
    if (format.sizeBytes && format.sizeBytes > LIMITS.maxFileBytes) {
      throw new AppError('FILE_TOO_LARGE');
    }

    const id = `${String(info.id)
      .replace(/[^\w-]/g, '')
      .slice(0, 30)}-${format.mediaType ?? 'video'}-${format.height ?? format.bitrate ?? 'x'}-${Date.now().toString(36)}`;

    queue().add({
      id,
      pageUrl,
      platform: info.platform,
      mediaType: format.mediaType ?? 'video',
      title: info.title,
      thumbnail: info.thumbnail ?? null,
      duration: info.duration ?? null,
      quality: format.quality ?? null,
      height: format.height ?? null,
      bitrate: format.bitrate ?? null,
      sizeBytes: format.sizeBytes ?? null,
      mime: format.mime,
      ext: format.ext ?? extensionFromMime(format.mime),
      mode: format.mode ?? 'direct',
      sourceUrl: format.url,
      tiktokGrant,
      albumName,
      status: 'queued',
      progress: 0,
      speed: 0,
      eta: null,
      tmpPath: null,
      resumeData: null,
      createdAt: Date.now(),
    });
    pump();
    return id;
  }

  async function pause(id: string) {
    const item = find(id);
    if (!item) return;
    if (!running.has(id)) {
      queue().update(id, { status: 'paused', speed: 0, eta: null });
      progress.setStatic(id, item.progress);
      return;
    }
    try {
      const resumeData = await transfer.pause(id);
      queue().update(id, { resumeData });
    } catch (error) {
      logger.warn('pause failed', error instanceof Error ? error.message : String(error));
    }
  }

  function resume(id: string) {
    const item = find(id);
    if (!item || item.status !== 'paused') return;
    queue().update(id, { status: 'queued', error: null });
    pump();
  }

  async function cancel(id: string) {
    const item = find(id);
    if (!item) return;
    if (!running.has(id)) {
      await deleteQuiet(item.tmpPath);
      progress.reset(id);
      queue().remove(id);
      return;
    }
    try {
      await transfer.cancel(id);
    } catch (error) {
      logger.warn('cancel failed', error instanceof Error ? error.message : String(error));
    }
  }

  function init() {
    pump();
  }

  function pump() {
    const max = LIMITS.maxConcurrentDownloads;
    for (const item of nextToStart(queue().items, running, max)) {
      running.add(item.id);
      run(item.id)
        .catch((error) => logger.error('engine crashed', error?.message))
        .finally(() => {
          running.delete(item.id);
          transfer.cleanup(item.id);
          pump();
        });
    }
  }

  async function run(id: string) {
    let item = find(id);
    if (!item) return;
    queue().update(id, { status: 'downloading', error: null });
    item = find(id);
    if (!item) return;

    let activityId: string | null = null;
    try {
      const [registeredActivityId] = await Promise.all([
        beginDownloadActivity({
          platform: item.platform,
          mediaType: item.mediaType,
          height: item.height,
          bitrate: item.bitrate,
          sizeBytes: item.sizeBytes,
          ...(item.platform === 'tiktok' && item.tiktokGrant
            ? { sourceUrl: item.sourceUrl, tiktokGrant: item.tiktokGrant }
            : {}),
        }),
        runPreflight(item),
      ]);
      activityId = registeredActivityId;

      const path = await transfer.download(item);
      const intent = transfer.getIntent(id);

      if (intent === 'pause') {
        queue().update(id, { status: 'paused', speed: 0, eta: null });
        await finishDownloadActivityQuietly(activityId, { status: 'FAILED', errorCode: 'CANCELLED' });
        return;
      }
      if (intent === 'cancel') {
        await deleteQuiet(find(id)?.tmpPath ?? item.tmpPath);
        progress.reset(id);
        queue().remove(id);
        await finishDownloadActivityQuietly(activityId, { status: 'FAILED', errorCode: 'CANCELLED' });
        return;
      }
      if (intent === 'toolarge') throw new AppError('FILE_TOO_LARGE');
      if (!path) return;

      queue().update(id, { status: 'saving', progress: 1, speed: 0, eta: null });
      progress.setStatic(id, 1);

      const saved = await verifyAndSaveMedia(item, path);
      recordCompletedHistory(item, saved);
      progress.reset(id);
      queue().remove(id);
      await finishDownloadActivityQuietly(activityId, {
        status: 'COMPLETED',
        sizeBytes: saved.size,
      });
    } catch (error) {
      await deleteQuiet(find(id)?.tmpPath ?? item.tmpPath);
      const err = recordFailedHistory(id, item, error);
      progress.reset(id);
      queue().remove(id);
      await finishDownloadActivityQuietly(activityId, {
        status: 'FAILED',
        errorCode: err.code,
      });
    }
  }

  return { enqueue, pause, resume, cancel, init };
}
