import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { useSessionStore } from '@/features/auth/session.store';
import { Button, Card, GradientButton, Header, Screen, Text } from '@/shared/components';
import { useTheme } from '@/shared/theme';

export function LoginScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { login, busy, error, clearError } = useSessionStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const submit = async () => {
    const ok = await login(email, password);
    if (ok) router.replace('/(tabs)/explore');
  };

  return (
    <Screen scroll>
      <Header title="Iniciar sesión" showBack />
      <Card className="gap-4">
        <Text variant="caption" tone="muted">
          Accede con tu cuenta de SaveClip para usar tu plan en todos tus dispositivos.
        </Text>
        <TextInput
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            if (error) clearError();
          }}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          placeholder="Correo electrónico"
          placeholderTextColor={colors.contentMuted}
          accessibilityLabel="Correo electrónico"
          className="min-h-[48px] rounded-xl border border-outline px-4 font-body text-base text-content dark:border-outline-dark dark:text-content-dark"
        />
        <TextInput
          value={password}
          onChangeText={(v) => {
            setPassword(v);
            if (error) clearError();
          }}
          autoCapitalize="none"
          autoComplete="current-password"
          secureTextEntry
          placeholder="Contraseña"
          placeholderTextColor={colors.contentMuted}
          accessibilityLabel="Contraseña"
          className="min-h-[48px] rounded-xl border border-outline px-4 font-body text-base text-content dark:border-outline-dark dark:text-content-dark"
        />
        {error ? <Text tone="error">{error}</Text> : null}
        <GradientButton
          label={busy ? 'Ingresando…' : 'Iniciar sesión'}
          disabled={busy || !email.trim() || !password}
          onPress={() => void submit()}
        />
        <View className="flex-row items-center justify-between pt-1">
          <Pressable onPress={() => router.push('/(auth)/forgot-password')} className="py-2">
            <Text variant="caption" className="text-primary-500">
              ¿Olvidaste tu contraseña?
            </Text>
          </Pressable>
          <Pressable onPress={() => router.replace('/(auth)/register')} className="py-2">
            <Text variant="caption" className="text-primary-500">
              Crear cuenta
            </Text>
          </Pressable>
        </View>
      </Card>
      <View className="mt-4">
        <Button
          label="Volver al inicio"
          variant="outlined"
          onPress={() => router.replace('/(tabs)/explore')}
        />
      </View>
    </Screen>
  );
}
