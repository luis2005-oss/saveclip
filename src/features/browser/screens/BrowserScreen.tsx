import { Button, Card, Header, Screen, Text } from '@/shared/components';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, TextInput, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewProps } from 'react-native-webview';

import { env } from '@/core/config/env';
import {
  getPlatformById,
  tiktokVideoUrlFromAppLink,
  type PlatformConfig,
} from '@/core/config/platforms';
import { isNavigationAllowed } from '@/core/security/webviewGuards';
import { getTikTokIncomingUrl, TIKTOK_LINK_INVALID_MESSAGE } from '@/core/security/incomingLink';
import { DownloadFlowModals, useDownloadFlow } from '@/features/downloads';
import { useSettingsStore } from '@/features/settings/store/settings.store';
import { showToast } from '@/shared/components';

import { BrowserToolbar } from '../components/BrowserToolbar';
import { DetectButton } from '../components/DetectButton';
import { useMediaDetection } from '../hooks/useMediaDetection';
import { SNIFFER_SCRIPT } from '../injected/sniffer.script';

/** Navegador interno: WebView restringido a la plataforma + detecciÃ³n de video + descarga. */
export function BrowserScreen() {
  const { platform: platformId, url: requestedUrl } = useLocalSearchParams();
  const platform = getPlatformById(String(platformId));
  if (!platform) return <Redirect href="/explore" />;
  if (platform.id === 'tiktok') {
    return <TikTokLinkScreen initialUrl={typeof requestedUrl === 'string' ? requestedUrl : ''} />;
  }
  let initialUrl = platform.url;
  let invalidRequestedUrl = false;
  if (platform.id === 'tiktok' && typeof requestedUrl === 'string') {
    const safeUrl = getTikTokIncomingUrl(requestedUrl);
    invalidRequestedUrl = safeUrl === null;
    if (safeUrl) initialUrl = safeUrl;
  }
  return (
    <Browser
      platform={platform}
      initialUrl={initialUrl}
      invalidRequestedUrl={invalidRequestedUrl}
    />
  );
}

function Browser({
  platform,
  initialUrl,
  invalidRequestedUrl,
}: {
  platform: PlatformConfig;
  initialUrl: string;
  invalidRequestedUrl: boolean;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const incognito = useSettingsStore((s) => s.incognito);
  const webRef = useRef<WebView<WebViewProps> | null>(null);
  const [nav, setNav] = useState({ canGoBack: false, canGoForward: false, url: initialUrl });
  const [webSourceUrl, setWebSourceUrl] = useState(initialUrl);
  const [loading, setLoading] = useState({ active: true, progress: 0 });
  const detection = useMediaDetection(platform);
  const { begin, modalProps } = useDownloadFlow();

  useEffect(() => {
    if (invalidRequestedUrl) showToast(TIKTOK_LINK_INVALID_MESSAGE, 'error');
  }, [invalidRequestedUrl]);

  // BotÃ³n fÃ­sico "atrÃ¡s" de Android: retrocede en el navegador antes de cerrarlo.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nav.canGoBack) {
        webRef.current?.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [nav.canGoBack]);

  // En modo incÃ³gnito se limpia la cachÃ© al salir.
  useEffect(
    () => () => {
      if (incognito) webRef.current?.clearCache?.(true);
    },
    [incognito],
  );

  // Con el servicio real solo se descarga desde la pÃ¡gina de UN video concreto: en el inicio o en un
  // feed no hay enlace al video que se ve, y los archivos "olfateados" suelen ser de otro video.
  const detected = detection.isVideoPage || (env.provider !== 'real' && detection.sniffedCount > 0);
  const modalActive = modalProps.sheet.visible && modalProps.sheet.status === 'loading';

  const onDetectPress = useCallback(() => {
    if (!detected) {
      showToast('Abre un video concreto (no el inicio ni el feed) para descargarlo', 'info');
      return;
    }
    begin(detection.snapshot());
  }, [detected, begin, detection]);

  // Guardia de navegaciÃ³n: solo https y dominios de la plataforma (bloquea intent://, file://, etc.).
  const onShouldStart = useCallback(
    (request) => {
      const tiktokVideoUrl =
        platform.id === 'tiktok' ? tiktokVideoUrlFromAppLink(request.url) : null;
      if (tiktokVideoUrl) {
        webRef.current?.stopLoading();
        setWebSourceUrl(tiktokVideoUrl);
        return false;
      }

      const allowed = isNavigationAllowed(request.url, platform, {
        isTopFrame: request.isTopFrame !== false,
      });
      const isTikTokAppLink =
        platform.id === 'tiktok' && request.url.toLowerCase().startsWith('snssdk');
      if (!allowed && !isTikTokAppLink) {
        showToast(`NavegaciÃ³n a ${platform.name} bloqueada por seguridad`, 'error');
      }
      return allowed;
    },
    [platform],
  );

  const onWebViewError = useCallback(
    (event) => {
      setLoading((current) => ({ ...current, active: false }));
      const { code, description } = event.nativeEvent;
      showToast(`No se pudo cargar ${platform.name} (${code}): ${description}`, 'error');
    },
    [platform.name],
  );

  const onWebViewHttpError = useCallback(
    (event) => {
      const { statusCode, url } = event.nativeEvent;
      if (!isNavigationAllowed(url, platform)) return;
      setLoading((current) => ({ ...current, active: false }));
      showToast(`${platform.name} respondiÃ³ con error HTTP ${statusCode}`, 'error');
    },
    [platform],
  );

  return (
    <View
      className="flex-1 bg-background dark:bg-background-dark"
      style={{ paddingTop: insets.top }}
    >
      <BrowserToolbar
        url={nav.url}
        loading={loading.active}
        progress={loading.progress}
        canGoBack={nav.canGoBack}
        canGoForward={nav.canGoForward}
        onBack={() => webRef.current?.goBack()}
        onForward={() => webRef.current?.goForward()}
        onReload={() => webRef.current?.reload()}
        onHome={() => router.replace('/explore')}
        onClose={() => router.back()}
      />

      {platform.id === 'tiktok' ? (
        <View className="border-b border-cyan-300/30 bg-neutral-900 px-4 py-3">
          <RNText className="font-label-medium text-center text-sm text-white">
            Para abrir un video de TikTok en SaveClip, toca Compartir &gt; SaveClip o pega el
            enlace. La descarga directa no estÃ¡ disponible.
          </RNText>
        </View>
      ) : null}

      <WebView<WebViewProps>
        ref={webRef}
        source={{ uri: webSourceUrl }}
        style={{ flex: 1, backgroundColor: '#0C0E12' }}
        // Seguridad
        originWhitelist={platform.id === 'tiktok' ? ['https://*', 'snssdk*://*'] : ['https://*']}
        onShouldStartLoadWithRequest={onShouldStart}
        onError={onWebViewError}
        onHttpError={onWebViewHttpError}
        onRenderProcessGone={({ nativeEvent }) => {
          setLoading((current) => ({ ...current, active: false }));
          showToast(
            nativeEvent.didCrash
              ? `El navegador de ${platform.name} se cerrÃ³ inesperadamente. Toca recargar.`
              : `El navegador de ${platform.name} se cerrÃ³. Toca recargar.`,
            'error',
          );
        }}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        allowsLinkPreview={false}
        mixedContentMode="never"
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        geolocationEnabled={false}
        incognito={incognito}
        cacheEnabled={!incognito}
        // DetecciÃ³n
        injectedJavaScriptBeforeContentLoaded={platform.sniffer ? SNIFFER_SCRIPT : undefined}
        onMessage={platform.sniffer ? detection.handleMessage : undefined}
        // Estado de navegaciÃ³n
        onNavigationStateChange={(s) => {
          setNav({ canGoBack: s.canGoBack, canGoForward: s.canGoForward, url: s.url });
          detection.handleNavigation(s);
        }}
        onLoadStart={() => setLoading((l) => ({ ...l, active: true }))}
        onLoadProgress={({ nativeEvent }) =>
          setLoading({ active: nativeEvent.progress < 1, progress: nativeEvent.progress })
        }
        onLoadEnd={() => setLoading((l) => ({ ...l, active: false }))}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction
        domStorageEnabled
        javaScriptEnabled
      />

      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          right: 16,
          bottom: insets.bottom + 24,
          gap: 12,
          alignItems: 'flex-end',
        }}
      >
        {platform.sniffer ? (
          <DetectButton
            state={modalActive ? 'detecting' : detected ? 'ready' : 'idle'}
            badge={detected ? 'âœ“' : null}
            onPress={onDetectPress}
          />
        ) : null}
      </View>

      <DownloadFlowModals {...modalProps} />
    </View>
  );
}

function TikTokLinkScreen({ initialUrl }: { initialUrl: string }) {
  const [url, setUrl] = useState(initialUrl);
  const { begin, modalProps } = useDownloadFlow();

  const verify = () => {
    const safeUrl = getTikTokIncomingUrl(url);

    if (!safeUrl) {
      showToast(TIKTOK_LINK_INVALID_MESSAGE, 'error');
      return;
    }

    begin({ url: safeUrl, platform: 'tiktok' });
  };

  return (
    <Screen scroll>
      <Header title="TikTok" showBack />

      <Card className="gap-4">
        <Text variant="heading">Descargar desde TikTok</Text>

        <Text tone="muted">
          Copia el enlace de una publicación y verifica
          los formatos disponibles.
        </Text>

        <TextInput
          value={url}
          onChangeText={setUrl}
          placeholder="Pega el enlace de TikTok"
          placeholderTextColor="#888888"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          className="min-h-[52px] rounded-xl border border-outline px-4 text-content dark:border-outline-dark dark:text-content-dark"
        />

        <Button
          label="Verificar enlace"
          disabled={!url.trim()}
          loading={modalProps.sheet.status === 'loading'}
          onPress={verify}
        />

        <Text variant="caption" tone="muted">
          Descarga únicamente contenido propio o autorizado.
        </Text>
      </Card>

      <DownloadFlowModals {...modalProps} />
    </Screen>
  );
}
