import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { useSessionStore } from '@/features/auth/session.store';
import { Card, GradientButton, Header, Screen, Text } from '@/shared/components';
import { useTheme } from '@/shared/theme';

export function RegisterScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { register, busy, error, clearError } = useSessionStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = async () => {
    if (password.length < 10) {
      setLocalError('La contraseña debe tener al menos 10 caracteres.');
      return;
    }
    if (password !== confirm) {
      setLocalError('Las contraseñas no coinciden.');
      return;
    }
    setLocalError(null);
    const ok = await register(email, password);
    if (ok) router.replace('/(tabs)/explore');
  };

  return (
    <Screen scroll>
      <Header title="Crear cuenta" showBack />
      <Card className="gap-4">
        <Text variant="caption" tone="muted">
          Tu cuenta empieza en el plan Free (hasta 720p) y podrás mejorar a Premium cuando quieras.
        </Text>
        <TextInput
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            setLocalError(null);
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
            setLocalError(null);
            if (error) clearError();
          }}
          autoCapitalize="none"
          secureTextEntry
          placeholder="Contraseña (mín. 10 caracteres)"
          placeholderTextColor={colors.contentMuted}
          accessibilityLabel="Contraseña"
          className="min-h-[48px] rounded-xl border border-outline px-4 font-body text-base text-content dark:border-outline-dark dark:text-content-dark"
        />
        <TextInput
          value={confirm}
          onChangeText={(v) => {
            setConfirm(v);
            setLocalError(null);
          }}
          autoCapitalize="none"
          secureTextEntry
          placeholder="Confirmar contraseña"
          placeholderTextColor={colors.contentMuted}
          accessibilityLabel="Confirmar contraseña"
          className="min-h-[48px] rounded-xl border border-outline px-4 font-body text-base text-content dark:border-outline-dark dark:text-content-dark"
        />
        {localError || error ? <Text tone="error">{localError ?? error}</Text> : null}
        <GradientButton
          label={busy ? 'Creando cuenta…' : 'Registrarme'}
          disabled={busy || !email.trim() || !password || !confirm}
          onPress={() => void submit()}
        />
        <View className="items-center pt-1">
          <Pressable onPress={() => router.replace('/(auth)/login')} className="py-2">
            <Text variant="caption" className="text-primary-500">
              ¿Ya tienes cuenta? Inicia sesión
            </Text>
          </Pressable>
        </View>
      </Card>
    </Screen>
  );
}
