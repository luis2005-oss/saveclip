import { AppError, toAppError } from './errors';
import { getDeviceAuthorization } from './deviceIdentity';
import { createHttpClient } from './httpClient';
import { env } from '@/core/config/env';
import { logger } from '@/core/logger';

type ActivityInput = {
  platform: string;
  mediaType: 'video' | 'audio' | 'image';
  height: number | null;
  bitrate: number | null;
  sizeBytes: number | null;
  sourceUrl?: string;
  tiktokGrant?: string | null;
};

export async function beginDownloadActivity(input: ActivityInput) {
  if (env.provider !== 'real' || !env.resolverUrl) return null;
  const headers = await getDeviceAuthorization();
  const { data } = await createHttpClient().post('/downloads', input, { headers });
  if (typeof data?.downloadId !== 'string') throw new AppError('INVALID_RESPONSE');
  return data.downloadId;
}

export async function finishDownloadActivityQuietly(
  downloadId: string | null,
  update: { status: 'COMPLETED' | 'FAILED'; sizeBytes?: number; errorCode?: string },
) {
  if (!downloadId) return;
  try {
    await finishDownloadActivity(downloadId, update);
  } catch (error) {
    logger.warn('download activity update failed', toAppError(error).code);
  }
}

export async function finishDownloadActivity(
  downloadId: string,
  update: { status: 'COMPLETED' | 'FAILED'; sizeBytes?: number; errorCode?: string },
) {
  if (env.provider !== 'real' || !env.resolverUrl) return;
  const headers = await getDeviceAuthorization();
  await createHttpClient().patch(`/downloads/${downloadId}`, update, { headers });
}
