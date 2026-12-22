import { create as createAxios } from 'axios';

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
