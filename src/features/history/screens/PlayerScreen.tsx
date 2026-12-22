import { useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { getAssetPlayableUri } from '@/core/storage';
import { EmptyState, Header, Screen, Text } from '@/shared/components';

import { AudioMiniPlayer } from '../components/AudioMiniPlayer';
import { useHistoryStore } from '../store/history.store';

/** Reproductor del video guardado. Busca la URI vigente en la galería por si cambió. */
export function PlayerScreen() {
  const { id } = useLocalSearchParams();
  const entry = useHistoryStore((s) => s.entries.find((e) => e.id === String(id)));
  const [uri, setUri] = useState(entry?.filePath ?? null);

  useEffect(() => {
    if (entry?.filePath && !uri) setUri(entry.filePath);
  }, [entry?.filePath, uri]);

  useEffect(() => {
    let alive = true;
    if (entry?.assetId) {
      getAssetPlayableUri(entry.assetId).then((fresh) => alive && fresh && setUri(fresh));
    }
    return () => {
      alive = false;
    };
  }, [entry?.assetId]);

  if (entry?.mediaType === 'audio') {
    return (
      <Screen edges={['top', 'bottom']} padded={false}>
        <View className="px-5">
          <Header title={entry.title ?? 'Reproductor'} showBack />
        </View>
        {uri ? (
          <View className="flex-1 items-center justify-center px-5">
            <AudioMiniPlayer uri={uri} title={entry.title} quality={entry.quality} />
          </View>
        ) : (
          <EmptyState
            icon="audiotrack"
            title="No se encontró el audio"
            description="Puede que lo hayas borrado de la galería."
          />
        )}
      </Screen>
    );
  }

  return <VideoPlayerScreen entry={entry} uri={uri} />;
}

function VideoPlayerScreen({ entry, uri }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.play();
  });

  return (
    <Screen edges={['top', 'bottom']} padded={false}>
      <View className="px-5">
        <Header title={entry?.title ?? 'Reproductor'} showBack />
      </View>
      {entry && uri ? (
        <VideoView player={player} style={{ flex: 1, backgroundColor: '#000' }} nativeControls contentFit="contain" />
      ) : (
        <EmptyState icon="videocam-off" title="No se encontró el archivo" description="Puede que lo hayas borrado de la galería." />
      )}
      {entry ? (
        <Text variant="caption" tone="muted" className="px-5 py-3 text-center">
          {entry.quality ?? ''}
        </Text>
      ) : null}
    </Screen>
  );
}
