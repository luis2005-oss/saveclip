import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DownloadPauseState } from 'expo-file-system';

import { persistStorage } from '@/core/storage';

import { normalizeAfterRestart } from '../services/queuePolicy';
import { useDownloadProgressStore } from './progress.store';

export type DownloadStatus = 'queued' | 'downloading' | 'paused' | 'saving';

export interface QueueItem {
  id: string;
  pageUrl: string;
  platform: 'youtube' | 'facebook' | 'tiktok' | 'instagram';
  mediaType: 'video' | 'audio' | 'image';
  title: string;
  thumbnail: string | null;
  duration: number | null;
  quality: string | null;
  height: number | null;
  bitrate: number | null;
  sizeBytes: number | null;
  mime: string;
  ext: string;
  mode: 'direct' | 'proxy';
  sourceUrl: string;
  tiktokGrant?: string | null;
  albumName: string;
  status: DownloadStatus;
  progress: number;
  speed: number;
  eta: number | null;
  tmpPath: string | null;
  resumeData: DownloadPauseState | null;
  createdAt: number;
  error?: string | null;
}

interface QueueStore {
  items: QueueItem[];
  add: (item: QueueItem) => void;
  update: (id: string, patch: Partial<QueueItem>) => void;
  remove: (id: string) => void;
}

/**
 * Cola de descargas activas (queued | downloading | paused | saving), en orden FIFO.
 * Se persiste para poder reanudar tras cerrar la app. Item:
 * { id, pageUrl, platform, title, thumbnail, duration, quality, height, bitrate, sizeBytes, mime, ext,
 *   mode, sourceUrl, tiktokGrant, albumName, status, progress, speed, eta, tmpPath, resumeData, createdAt }
 */
export const useQueueStore = create<QueueStore>()(
  persist(
    (set) => ({
      items: [],
      add: (item) => set((s) => ({ items: [...s.items, item] })),
      update: (id, patch) =>
        set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) })),
      remove: (id) => {
        useDownloadProgressStore.getState().clearProgress(id);
        set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
      },
    }),
    {
      name: 'saveclip.queue',
      version: 1,
      storage: persistStorage,
      partialize: (s) => ({ items: s.items }),
      merge: (persisted, current) => ({
        ...current,
        items: normalizeAfterRestart(
          (persisted as { items?: QueueItem[] } | undefined)?.items ?? [],
        ),
      }),
    },
  ),
);
