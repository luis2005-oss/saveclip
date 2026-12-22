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
        <View style={{ width: 84, height: 84, alignItems: 'center', justifyContent: 'center' }}>
          <Image
            source={require('../../../../assets/logo.png')}
            style={{
              position: 'absolute',
              width: 74,
              height: 74,
              transform: [{ translateY: 5 }],
              opacity: 0.55,
            }}
            tintColor="#FF4D6D"
            blurRadius={12}
            contentFit="contain"
            aria-hidden
          />
          <Image
            source={require('../../../../assets/logo.png')}
            style={{
              position: 'absolute',
              width: 68,
              height: 68,
              transform: [{ translateY: 2 }],
              opacity: 0.45,
            }}
            tintColor="#FFB3C1"
            blurRadius={5}
            contentFit="contain"
            aria-hidden
          />
          <Image
            source={require('../../../../assets/logo.png')}
            style={{ width: 64, height: 64 }}
            contentFit="contain"
            accessibilityLabel="Logo de SaveClip"
          />
        </View>
        <RNText className="font-headline-bold text-3xl text-white">SaveClip</RNText>
        {children}
      </View>
    </View>
  );
}
