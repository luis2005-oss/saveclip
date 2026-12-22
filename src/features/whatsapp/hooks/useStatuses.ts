import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState } from 'react-native';

import { toAppError, userMessage } from '@/core/api/errors';
import { useSettingsStore } from '@/features/settings/store/settings.store';
import { showToast } from '@/shared/components';

import { listStatuses, pickStatusFolder, saveStatus, shareStatus } from '../services/statusService';
import type { StatusItem, StatusVariant } from '../services/statusService';
import { useWhatsappStore } from '../store/whatsapp.store';

type StatusPhase = 'needs-access' | 'loading' | 'ready' | 'error';
type StatusState = { phase: StatusPhase; files: StatusItem[]; revoked: boolean };

/**
 * Estado de la pantalla de WhatsApp:
 * phase: 'needs-access' | 'loading' | 'ready' | 'error'.
 * Si el permiso de la carpeta fue revocado, vuelve a 'needs-access'.
 */
export function useStatuses() {
  const dirUri = useWhatsappStore((s) => s.dirUri);
  const variant = useWhatsappStore((s) => s.variant);
  const setAccess = useWhatsappStore((s) => s.setAccess);
  const clearAccess = useWhatsappStore((s) => s.clearAccess);
  const albumName = useSettingsStore((s) => s.albumName);
  const [state, setState] = useState<StatusState>({
    phase: dirUri ? 'loading' : 'needs-access',
    files: [],
    revoked: false,
  });
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!dirUri) {
      setState({ phase: 'needs-access', files: [], revoked: false });
      return;
    }
    setState((s) => ({ ...s, phase: 'loading' }));
    try {
      setState({ phase: 'ready', files: await listStatuses(dirUri), revoked: false });
    } catch {
      clearAccess(); // el permiso fue revocado o la carpeta ya no existe
      setState({ phase: 'needs-access', files: [], revoked: true });
    }
  }, [dirUri, clearAccess]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') load();
    });
    return () => subscription.remove();
  }, [load]);

  const grant = useCallback(
    async (variant: StatusVariant) => {
      try {
        const uri = await pickStatusFolder(variant);
        if (uri) setAccess(uri, variant);
      } catch (error) {
        showToast(toAppError(error).message, 'error'); // AppError ya trae un mensaje claro en español
      }
    },
    [setAccess],
  );

  const save = useCallback(
    async (item: StatusItem) => {
      setBusyId(item.id);
      try {
        await saveStatus(item, albumName);
        showToast('Guardado en tu galería', 'success');
        Alert.alert('Estado guardado', 'El estado se guardó en tu galería.');
      } catch (error) {
        const msg = userMessage(toAppError(error).code);
        showToast(msg, 'error');
        Alert.alert('No se pudo guardar', msg);
      } finally {
        setBusyId(null);
      }
    },
    [albumName],
  );

  const share = useCallback(async (item: StatusItem) => {
    try {
      await shareStatus(item);
    } catch (error) {
      showToast(userMessage(toAppError(error).code), 'error');
    }
  }, []);

  return { ...state, variant, busyId, reload: load, grant, save, share };
}
