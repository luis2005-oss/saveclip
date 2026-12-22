import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { Text as RNText, View } from 'react-native';

/** Marca y buscador centrados sobre el fondo de imagen de Inicio. */
export function AppHeader({ children }: { children: ReactNode }) {
  return (
    <View
      style={{ minHeight: 220, paddingHorizontal: 20, paddingBottom: 10 }}
      className="justify-end"
    >
      <View className="items-center gap-3">
        <Image
          source={require('../../../../assets/logo.png')}
          style={{ width: 64, height: 64 }}
          contentFit="contain"
          accessibilityLabel="Logo de SaveClip"
        />
        <RNText className="font-headline-bold text-3xl text-white">SaveClip</RNText>
        {children}
      </View>
    </View>
  );
}
