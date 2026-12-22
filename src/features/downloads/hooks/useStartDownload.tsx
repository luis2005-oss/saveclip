import { useCallback, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { toAppError, userMessage } from '@/core/api/errors';
import { usePermissions } from '@/core/permissions';
import { useSettingsStore } from '@/features/settings/store/settings.store';
import { showFeedbackModal, showToast } from '@/shared/components';

import { downloadEngine } from '../services/downloadEngine';

/**
 * Inicia una descarga pidiendo antes el permiso de galería (con pantalla explicativa).
 * `start(job)` devuelve 'started' | 'pending' (esperando permiso) | 'error'.
 * `gateProps` va al componente <PermissionGate/>.
 */
export function useStartDownload() {
  const { status, request, openSettings } = usePermissions();
  const albumName = useSettingsStore((s) => s.albumName);
  const [pending, setPending] = useState(null);
  const pendingRef = useRef(null);

  const enqueue = useCallback(
    (job) => {
      try {
        downloadEngine.enqueue({ ...job, albumName });
        showFeedbackModal('Descargando');
        return 'started';
      } catch (error) {
        showToast(userMessage(toAppError(error).code), 'error');
        return 'error';
      }
    },
    [albumName],
  );

  const start = useCallback(
    (job) => {
      if (job.mediaType === 'audio' && Platform.OS === 'ios') return enqueue(job);
      if (status === 'granted') return enqueue(job);
      pendingRef.current = job;
      setPending(job);
      return 'pending';
    },
    [status, enqueue],
  );

  const allow = useCallback(async () => {
    const next = status === 'blocked' ? (openSettings(), status) : await request();
    if (next === 'granted' && pendingRef.current) {
      enqueue(pendingRef.current);
      pendingRef.current = null;
      setPending(null);
    }
  }, [status, request, openSettings, enqueue]);

  const dismiss = useCallback(() => {
    pendingRef.current = null;
    setPending(null);
  }, []);

  return { start, gateProps: { visible: Boolean(pending), status, onAllow: allow, onClose: dismiss } };
}
