import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useShareIntentContext } from 'expo-share-intent';

import { toAppError, userMessage } from '@/core/api/errors';
import { extractFirstUrlFromText } from '@/core/security/incomingLink';
import { validatePageUrl } from '@/core/security/validateUrl';
import { showToast } from '@/shared/components';

/**
 * Recibe enlaces compartidos desde cualquier app en Android (YouTube, TikTok, Instagram, Facebook)
 * y abre directamente la hoja de opciones de descarga sin navegar a sitios externos.
 */
export function useIncomingLink() {
  const router = useRouter();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();

  useEffect(() => {
    if (!hasShareIntent) return;

    try {
      const rawUrl = extractFirstUrlFromText(shareIntent.webUrl ?? shareIntent.text);
      const { url, platform } = validatePageUrl(rawUrl);
      router.replace({
        pathname: '/(tabs)/explore',
        params: {
          incomingUrl: url,
          incomingPlatform: platform,
          incomingTs: String(Date.now()),
        },
      });
    } catch (error) {
      showToast(userMessage(toAppError(error).code), 'error');
    } finally {
      resetShareIntent(true);
    }
  }, [hasShareIntent, resetShareIntent, router, shareIntent.text, shareIntent.webUrl]);
}
