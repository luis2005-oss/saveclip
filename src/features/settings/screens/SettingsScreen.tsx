import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Switch, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';

import { checkForAppUpdate, downloadAndInstallUpdate } from '@/core/api/appUpdate';
import { env } from '@/core/config/env';
import { useAccountStore } from '@/features/account/account.store';
import { features } from '@/core/config/features';
import { usePermissions } from '@/core/permissions';
import { QUALITY_OPTIONS } from '@/core/resolvers';
import { clearTmp } from '@/core/storage';
import { Button, Card, Chip, Header, ProgressBar, Screen, Text, showToast } from '@/shared/components';
import { useTheme } from '@/shared/theme';
import { formatBytes } from '@/shared/utils/format';

import { EngineStatus } from '../components/EngineStatus';
import { useSettingsStore } from '../store/settings.store';

const THEMES = [
  { value: 'system', label: 'Sistema' },
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
] as const;

const PERMISSION_LABEL = {
  checking: 'Comprobando…',
  granted: 'Concedido',
  undetermined: 'Sin solicitar',
  denied: 'Denegado',
  blocked: 'Bloqueado (actívalo en Ajustes)',
  unavailable: 'No disponible en Expo Go para Android',
};

function Row({ title, children }) {
  return (
    <Card className="gap-3">
      <Text variant="heading">{title}</Text>
      {children}
    </Card>
  );
}

export function SettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const s = useSettingsStore();
  const account = useAccountStore();
  const permission = usePermissions();
  const [album, setAlbum] = useState(s.albumName);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);

  const installUpdate = async (url: string) => {
    setUpdateProgress(0);
    try {
      await downloadAndInstallUpdate(url, (p) => setUpdateProgress(p));
    } catch {
      showToast('No se pudo descargar la actualización. Intenta de nuevo.', 'error');
    } finally {
      setUpdateProgress(null);
    }
  };

  const checkUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const info = await checkForAppUpdate();
      if (info.available && info.downloadUrl) {
        Alert.alert(
          'Actualización disponible',
          `Hay una nueva versión (${info.latestTag ?? 'nueva'}) lista para instalar.`,
          [
            { text: 'Ahora no', style: 'cancel' },
            { text: 'Actualizar ahora', onPress: () => void installUpdate(info.downloadUrl!) },
          ],
        );
      } else {
        showToast('Ya tienes la última versión instalada', 'success');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const clearCache = async () => {
    const bytes = await clearTmp();
    showToast(bytes > 0 ? `Caché limpiada (${formatBytes(bytes)})` : 'No había archivos temporales', 'success');
  };

  const requestGalleryPermission = async () => {
    const next = await permission.request();
    if (next === 'granted') {
      showToast('Permiso de galería concedido', 'success');
    } else if (next === 'unavailable') {
      Alert.alert(
        'Permiso no disponible en Expo Go',
        'SaveClip se está ejecutando dentro de Expo Go. Android solo puede conceder permisos a la app anfitriona, no a la simulación de SaveClip. Para pedir los permisos propios de SaveClip, instala una development build creada con Expo EAS.',
      );
    } else {
      Alert.alert('Permiso no concedido', 'Android no concedió el acceso a videos y audios. Puedes volver a intentarlo o habilitarlo en Ajustes.', [
        { text: 'Ahora no', style: 'cancel' },
        { text: 'Abrir Ajustes', onPress: permission.openSettings },
      ]);
    }
  };

  const copyUserId = async () => {
    if (!account.userId) return;
    await Clipboard.setStringAsync(account.userId);
    showToast('ID de usuario copiado', 'success');
  };

  const planLabel = {
    FREE: 'Gratis',
    PREMIUM: 'Premium',
    ADMIN: 'Admin',
  }[account.role];

  return (
    <Screen scroll>
      <Header title="Ajustes" />

      <View className="gap-3">
        <Row title="Cuenta y plan">
          <Text variant="label">{account.status === 'loading' ? 'Verificando…' : planLabel}</Text>
          {account.error ? <Text variant="caption" tone="error">{account.error}</Text> : null}
          {account.userId ? (
            <Button label="Copiar ID de usuario" variant="outlined" onPress={copyUserId} />
          ) : null}
          <Button
            label="Actualizar plan"
            variant="secondary"
            loading={account.status === 'loading'}
            onPress={() => void account.load()}
          />
          <Text variant="caption" tone="muted">
            Los cambios de plan se asignan manualmente por ahora; los pagos aún no están conectados.
          </Text>
        </Row>

        <Row title="Calidad por defecto">
          <Text variant="caption" tone="muted">
            Si el video no tiene esa calidad, se elige la más cercana disponible.
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {QUALITY_OPTIONS.map((o) => (
              <Chip key={String(o.value)} label={o.label} selected={s.defaultQuality === o.value} onPress={() => s.setDefaultQuality(o.value)} />
            ))}
          </View>
        </Row>

        <Row title="Tema">
          <View className="flex-row flex-wrap gap-2">
            {THEMES.map((o) => (
              <Chip key={o.value} label={o.label} selected={s.themeMode === o.value} onPress={() => s.setThemeMode(o.value)} />
            ))}
          </View>
        </Row>

        <Row title="Nombre del álbum">
          <TextInput
            value={album}
            onChangeText={setAlbum}
            onEndEditing={() => s.setAlbumName(album.trim() || 'SaveClip')}
            maxLength={40}
            accessibilityLabel="Nombre del álbum"
            placeholderTextColor={colors.contentMuted}
            className="min-h-[48px] rounded-xl border border-outline px-4 font-body text-base text-content dark:border-outline-dark dark:text-content-dark"
          />
        </Row>

        <Row title="Navegador">
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text variant="label">Modo incógnito</Text>
              <Text variant="caption" tone="muted">
                No guarda cookies ni sesiones. Recomendado: SaveClip nunca necesita tu cuenta.
              </Text>
            </View>
            <Switch value={s.incognito} onValueChange={s.setIncognito} trackColor={{ true: '#FF4757' }} />
          </View>
        </Row>

        <Row title="Permiso de galería">
          <Text style={permission.status === 'granted' ? { color: '#2ED573' } : undefined}>
            {PERMISSION_LABEL[permission.status]}
          </Text>
          {permission.status === 'unavailable' ? (
            <Text variant="caption" tone="muted">
              Ejecuta SaveClip como una development build para conceder los permisos a la app, no a Expo Go.
            </Text>
          ) : null}
          {permission.status !== 'granted' ? (
            <Button
              label={permission.status === 'blocked' ? 'Abrir ajustes' : 'Conceder permiso'}
              variant="secondary"
              onPress={permission.status === 'blocked' ? permission.openSettings : requestGalleryPermission}
            />
          ) : null}
          <Button label="Administrar permiso en Ajustes" variant="outlined" onPress={permission.openSettings} />
        </Row>

        <Row title="Almacenamiento">
          <Button label="Limpiar caché (descargas incompletas)" variant="outlined" onPress={clearCache} />
        </Row>

        <EngineStatus mock={env.provider === 'mock'} />

        <Row title="Aviso legal">
          <Text variant="caption" tone="muted">
            Usa esta app solo con contenido propio o con permiso del autor. Descargar contenido puede incumplir los términos de las plataformas y los derechos de autor. Tú eres responsable del uso que le des.
          </Text>
        </Row>

        <Card className="flex-row items-center justify-between">
          <Text variant="label">Versión</Text>
          <Text tone="muted">
            {env.appVersion}
            {env.buildNumber ? ` (b${env.buildNumber})` : ''} ·{' '}
            {env.provider === 'mock' ? 'motor simulado' : 'motor real'}
          </Text>
        </Card>

        {updateProgress !== null ? (
          <Card className="gap-2">
            <Text variant="label">
              Descargando actualización… {Math.round(updateProgress * 100)}%
            </Text>
            <ProgressBar value={updateProgress} tone="brand" />
          </Card>
        ) : (
          <Button
            label={checkingUpdate ? 'Buscando actualización…' : 'Buscar actualización de la app'}
            variant="outlined"
            icon="system-update"
            loading={checkingUpdate}
            onPress={() => void checkUpdate()}
          />
        )}

        {features.devTools ? (
          <Button variant="outlined" icon="palette" label="Sistema de diseño (dev)" onPress={() => router.push('/dev/design-system')} />
        ) : null}
      </View>
    </Screen>
  );
}
