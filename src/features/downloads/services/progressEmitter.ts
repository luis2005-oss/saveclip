import { LIMITS } from '@/core/config/limits';

import { useDownloadProgressStore } from '../store/progress.store';

export interface ProgressMeter {
  t: number;
  bytes: number;
  speed: number;
  lastUi: number;
}

const PROGRESS_THROTTLE_MS = 250; // ~4 actualizaciones por segundo

/**
 * Emisor de progreso desacoplado de la persistencia de cola.
 * Calcula velocidad suavizada y ETA, y limita las emisiones a ~4/s.
 */
export function createProgressEmitter() {
  const meters = new Map<string, ProgressMeter>();

  function emit(
    id: string,
    {
      totalBytesWritten,
      totalBytesExpectedToWrite,
      fallbackSizeBytes,
      onLimitExceeded,
    }: {
      totalBytesWritten: number;
      totalBytesExpectedToWrite: number;
      fallbackSizeBytes: number | null;
      onLimitExceeded: () => void;
    },
  ) {
    const now = Date.now();
    const m = meters.get(id) ?? { t: now, bytes: totalBytesWritten, speed: 0, lastUi: 0 };

    const dt = (now - m.t) / 1000;
    if (dt >= 0.5) {
      const instant = (totalBytesWritten - m.bytes) / dt;
      m.speed = m.speed ? m.speed * 0.7 + instant * 0.3 : instant;
      m.t = now;
      m.bytes = totalBytesWritten;
    }

    const total = totalBytesExpectedToWrite > 0 ? totalBytesExpectedToWrite : (fallbackSizeBytes ?? 0);
    const progress = total > 0 ? Math.min(0.99, totalBytesWritten / total) : 0;
    const eta =
      m.speed > 0 && total > totalBytesWritten ? (total - totalBytesWritten) / m.speed : null;

    if (now - m.lastUi >= PROGRESS_THROTTLE_MS) {
      m.lastUi = now;
      useDownloadProgressStore.getState().setProgress(id, { progress, speed: m.speed, eta });
    }
    meters.set(id, m);

    if (totalBytesWritten > LIMITS.maxFileBytes) {
      onLimitExceeded();
    }
  }

  function reset(id: string) {
    meters.delete(id);
    useDownloadProgressStore.getState().clearProgress(id);
  }

  function setStatic(id: string, progress: number) {
    useDownloadProgressStore.getState().setProgress(id, { progress, speed: 0, eta: null });
  }

  return { emit, reset, setStatic };
}
