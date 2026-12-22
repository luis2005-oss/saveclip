import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { Button, Card, GradientButton, Icon, Screen, Text } from '@/shared/components';

/** Pantalla de bienvenida para iniciar sesión, registrarse o continuar como invitado (Free). */
export function WelcomeScreen() {
  const router = useRouter();

  return (
    <Screen scroll>
      <View className="flex-1 justify-between gap-6 py-8">
        <View className="items-center gap-4 pt-6">
          <View className="h-20 w-20 items-center justify-center rounded-3xl bg-primary-500/15">
            <Icon name="bolt" size={44} color="#FF4757" />
          </View>
          <Text variant="title" className="text-center">
            SaveClip
          </Text>
          <Text tone="muted" className="text-center">
            Guarda videos y audio rápido en tu dispositivo. Inicia sesión para sincronizar tu plan Premium o continúa como invitado (hasta 720p).
          </Text>
        </View>

        <Card className="gap-3">
          <GradientButton label="Iniciar sesión" onPress={() => router.push('/(auth)/login')} />
          <Button
            label="Crear cuenta gratis"
            variant="outlined"
            onPress={() => router.push('/(auth)/register')}
          />
          <Button
            label="Continuar como invitado (Free)"
            variant="outlined"
            onPress={() => router.replace('/(tabs)/explore')}
          />
        </Card>
      </View>
    </Screen>
  );
}
