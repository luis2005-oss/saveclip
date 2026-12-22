import { create } from 'zustand';

export interface DownloadProgressSnapshot {
  progress: number;
  speed: number;
  eta: number | null;
}

interface DownloadProgressStore {
  byId: Record<string, DownloadProgressSnapshot>;
  setProgress: (id: string, snapshot: DownloadProgressSnapshot) => void;
  clearProgress: (id: string) => void;
}

/**
 * Estado efímero de progreso/velocidad/ETA (sin persistencia en AsyncStorage).
 * Evita serializar y escribir la cola en disco en cada tick de descarga.
 */
export const useDownloadProgressStore = create<DownloadProgressStore>((set) => ({
  byId: {},
  setProgress: (id, snapshot) =>
    set((s) => ({
      byId: { ...s.byId, [id]: snapshot },
    })),
  clearProgress: (id) =>
    set((s) => {
      if (!(id in s.byId)) return s;
      const next = { ...s.byId };
      delete next[id];
      return { byId: next };
    }),
}));
