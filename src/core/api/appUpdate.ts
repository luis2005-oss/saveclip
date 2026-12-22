import { create as createAxios } from 'axios';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';

import { env } from '@/core/config/env';

const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/wynsley/saveclip/releases/latest';

export type AppUpdateInfo = {
  available: boolean;
  latestTag: string | null;
  downloadUrl: string | null;
};

export function parseBuildNumberFromTag(tag: string | undefined): number {
  if (!tag) return 0;
  const match = /-b(\d+)$/i.exec(tag.trim());
  return match ? Number(match[1]) : 0;
}

function isTrustedUpdateUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'github.com' || parsed.hostname.endsWith('.githubusercontent.com'))
    );
  } catch {
    return false;
  }
}

/**
 * Consulta el último Release público en GitHub y compara el número de build
 * contra el buildNumber incrustado en el APK actual.
 */
export async function checkForAppUpdate(): Promise<AppUpdateInfo> {
  try {
    const { data } = await createAxios({ timeout: 5_000 }).get(GITHUB_LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    const tag = typeof data?.tag_name === 'string' ? data.tag_name : null;
    const assets = Array.isArray(data?.assets) ? data.assets : [];
    const apkAsset = assets.find(
      (a: { name?: string; browser_download_url?: string }) =>
        typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.apk'),
    );
    const downloadUrl =
      typeof apkAsset?.browser_download_url === 'string'
        ? apkAsset.browser_download_url
        : typeof data?.html_url === 'string'
          ? data.html_url
          : null;

    const remoteBuild = parseBuildNumberFromTag(tag ?? undefined);
    const currentBuild = env.buildNumber;
    const available = Boolean(downloadUrl && remoteBuild > 0 && remoteBuild > currentBuild);
    return { available, latestTag: tag, downloadUrl };
  } catch {
    return { available: false, latestTag: null, downloadUrl: null };
  }
}

/**
 * Descarga el APK de actualización dentro de la app reportando progreso [0..1]
 * y lanza el instalador nativo de Android automáticamente al terminar.
 */
export async function downloadAndInstallUpdate(
  downloadUrl: string,
  onProgress?: (progress: number) => void,
): Promise<void> {
  if (!isTrustedUpdateUrl(downloadUrl)) {
    throw new Error('URL de actualización no confiable.');
  }

  if (Platform.OS !== 'android' || !downloadUrl.toLowerCase().includes('.apk')) {
    await Linking.openURL(downloadUrl);
    return;
  }

  const dest = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory}saveclip-update.apk`;
  await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});

  const resumable = FileSystem.createDownloadResumable(
    downloadUrl,
    dest,
    {},
    ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
      if (totalBytesExpectedToWrite > 0) {
        onProgress?.(Math.min(1, totalBytesWritten / totalBytesExpectedToWrite));
      }
    },
  );

  const result = await resumable.downloadAsync();
  if (!result?.uri || (result.status && result.status >= 400)) {
    await Linking.openURL(downloadUrl);
    return;
  }

  onProgress?.(1);
  const contentUri = await FileSystem.getContentUriAsync(result.uri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    flags: 0x10000001, // FLAG_ACTIVITY_NEW_TASK | FLAG_GRANT_READ_URI_PERMISSION
    type: 'application/vnd.android.package-archive',
  });
}
