import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Switch, TextInput, View } from 'react-native';

import { checkForAppUpdate, downloadAndInstallUpdate } from '@/core/api/appUpdate';
import { env } from '@/core/config/env';
import { features } from '@/core/config/features';
import { usePermissions } from '@/core/permissions';
import { QUALITY_OPTIONS } from '@/core/resolvers';
import { clearTmp } from '@/core/storage';
import { useAccountStore } from '@/features/account/account.store';
import { useSessionStore } from '@/features/auth/session.store';
import {
  Chip,
  Header,
  Icon,
  ProgressBar,
  Screen,
  SectionLabel,
  Text,
  showToast,
} from '@/shared/components';
import type { IconName } from '@/shared/components/Icon';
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
  unavailable: 'No disponible en Expo Go',
};

function SettingRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  tone,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  tone?: 'default' | 'success' | 'error';
}) {
  const content = (
    <View className="min-h-[54px] flex-row items-center gap-3 border-b border-outline/40 py-3 dark:border-outline-dark/40">
      <Icon name={icon} size={22} muted />
      <View className="flex-1 gap-0.5">
        <Text variant="body" className="font-label text-[16px]">
          {title}
        </Text>
        {subtitle ? (
          <Text
            variant="body"
            tone={tone === 'error' ? 'error' : 'muted'}
            className="text-[13.5px]"
            style={tone === 'success' ? { color: '#2ED573' } : undefined}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-right" size={20} muted /> : null)}
    </View>
  );

  if (!onPress) return content;
  return (
    <Pressable onPress={onPress} className="active:opacity-70">
      {content}
    </Pressable>
  );
}

export function SettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const s = useSettingsStore();
  const account = useAccountStore();
  const session = useSessionStore();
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
    if (checkingUpdate || updateProgress !== null) return;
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
    showToast(
      bytes > 0 ? `Caché limpiada (${formatBytes(bytes)})` : 'No había archivos temporales',
      'success',
    );
  };

  const requestGalleryPermission = async () => {
    const next = await permission.request();
    if (next === 'granted') {
      showToast('Permiso de galería concedido', 'success');
    } else if (next !== 'unavailable') {
      Alert.alert(
        'Permiso no concedido',
        'Android no concedió el acceso a videos y audios. Puedes habilitarlo en Ajustes.',
        [
          { text: 'Ahora no', style: 'cancel' },
          { text: 'Abrir Ajustes', onPress: permission.openSettings },
        ],
      );
    }
  };

  const effectiveRole = session.user?.role ?? account.role;
  const planLabel = {
    FREE: 'Gratis (hasta 720p)',
    PREMIUM: 'Premium (hasta 4K)',
    ADMIN: 'Administrador',
  }[effectiveRole];

  return (
    <Screen scroll>
      <Header title="Ajustes" />

      <View className="gap-6 pb-6">
        <View className="gap-1">
          <SectionLabel label="Cuenta" icon="person" />
          <SettingRow
            icon="badge"
            title={session.user?.email ?? 'Modo invitado'}
            subtitle={`Plan actual: ${planLabel}`}
            onPress={() => router.push('/account')}
          />
          {effectiveRole === 'FREE' ? (
            <SettingRow
              icon="workspace-premium"
              title="Hazte Premium"
              subtitle="1080p, 2K, 4K · Audio 320 kbps"
              onPress={() => router.push('/premium')}
            />
          ) : null}
        </View>

        <View className="gap-3">
          <SectionLabel label="Preferencias" icon="tune" />
          <View className="gap-2">
            <Text variant="body" className="font-label text-[15px]">
              Calidad por defecto
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {QUALITY_OPTIONS.map((o) => (
                <Chip
                  key={String(o.value)}
                  label={o.label}
                  selected={s.defaultQuality === o.value}
                  onPress={() => s.setDefaultQuality(o.value)}
                />
              ))}
            </View>
          </View>

          <View className="gap-2 pt-1">
            <Text variant="body" className="font-label text-[15px]">
              Tema
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {THEMES.map((o) => (
                <Chip
                  key={o.value}
                  label={o.label}
                  selected={s.themeMode === o.value}
                  onPress={() => s.setThemeMode(o.value)}
                />
              ))}
            </View>
          </View>

          <View className="gap-2 pt-1">
            <Text variant="body" className="font-label text-[15px]">
              Nombre del álbum
            </Text>
            <TextInput
              value={album}
              onChangeText={setAlbum}
              onEndEditing={() => s.setAlbumName(album.trim() || 'SaveClip')}
              maxLength={40}
              accessibilityLabel="Nombre del álbum"
              placeholderTextColor={colors.contentMuted}
              className="min-h-[44px] border-b border-outline px-1 font-body text-base text-content dark:border-outline-dark dark:text-content-dark"
            />
          </View>

          <SettingRow
            icon="visibility-off"
            title="Modo incógnito en navegador"
            subtitle="No guarda cookies ni sesiones."
            right={
              <Switch
                value={s.incognito}
                onValueChange={s.setIncognito}
                trackColor={{ false: colors.outline, true: colors.primary }}
                thumbColor="#FFFFFF"
              />
            }
          />
        </View>

        <View className="gap-1">
          <SectionLabel label="Sistema" icon="settings" />
          <SettingRow
            icon="photo-library"
            title="Permiso de galería"
            subtitle={PERMISSION_LABEL[permission.status]}
            tone={permission.status === 'granted' ? 'success' : 'default'}
            onPress={
              permission.status === 'undetermined' || permission.status === 'denied'
                ? requestGalleryPermission
                : permission.openSettings
            }
          />
          <SettingRow
            icon="cleaning-services"
            title="Limpiar caché"
            subtitle="Borra descargas temporales incompletas"
            onPress={clearCache}
          />
          {updateProgress !== null ? (
            <View className="gap-2 border-b border-outline/40 py-3 dark:border-outline-dark/40">
              <Text variant="body" className="font-label text-[15px]">
                Descargando actualización… {Math.round(updateProgress * 100)}%
              </Text>
              <ProgressBar value={updateProgress} tone="brand" />
            </View>
          ) : (
            <SettingRow
              icon="system-update"
              title={checkingUpdate ? 'Buscando actualización…' : 'Buscar actualización'}
              subtitle={`Versión ${env.appVersion}${env.buildNumber ? ` (b${env.buildNumber})` : ''} · ${
                env.provider === 'mock' ? 'motor simulado' : 'motor real'
              }`}
              onPress={() => void checkUpdate()}
            />
          )}
          {features.devTools ? (
            <SettingRow
              icon="palette"
              title="Sistema de diseño (dev)"
              onPress={() => router.push('/dev/design-system')}
            />
          ) : null}
        </View>

        <EngineStatus mock={env.provider === 'mock'} />

        <Text variant="body" tone="muted" className="text-[13px] leading-5">
          Aviso legal: usa SaveClip solo con contenido propio o con permiso del autor. Tú eres
          responsable del uso que le des.
        </Text>
      </View>
    </Screen>
  );
}
