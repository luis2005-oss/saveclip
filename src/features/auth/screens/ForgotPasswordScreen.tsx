import { useRouter } from 'expo-router';
import { useState } from 'react';
import { TextInput } from 'react-native';

import { useSessionStore } from '@/features/auth/session.store';
import { Button, Card, GradientButton, Header, Screen, Text } from '@/shared/components';
import { useTheme } from '@/shared/theme';

export function ForgotPasswordScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { requestPasswordReset, resetPassword, busy, error, clearError } = useSessionStore();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [done, setDone] = useState(false);

  const sendCode = async () => {
    const ok = await requestPasswordReset(email);
    if (ok) setSent(true);
  };

  const confirmReset = async () => {
    const ok = await resetPassword(token, newPassword);
    if (ok) setDone(true);
  };

  return (
    <Screen scroll>
      <Header title="Recuperar contraseña" showBack />
      <Card className="gap-4">
        {done ? (
          <>
            <Text variant="heading">Contraseña actualizada</Text>
            <Text variant="caption" tone="muted">
              Ya puedes iniciar sesión con tu nueva contraseña.
            </Text>
            <GradientButton label="Ir a iniciar sesión" onPress={() => router.replace('/(auth)/login')} />
          </>
        ) : !sent ? (
          <>
            <Text variant="caption" tone="muted">
              Ingresa tu correo y te enviaremos un código para restablecer tu contraseña.
            </Text>
            <TextInput
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                if (error) clearError();
              }}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="Correo electrónico"
              placeholderTextColor={colors.contentMuted}
              className="min-h-[48px] rounded-xl border border-outline px-4 font-body text-base text-content dark:border-outline-dark dark:text-content-dark"
            />
            {error ? <Text tone="error">{error}</Text> : null}
            <GradientButton
              label={busy ? 'Enviando…' : 'Enviar instrucciones'}
              disabled={busy || !email.trim()}
              onPress={() => void sendCode()}
            />
          </>
        ) : (
          <>
            <Text variant="caption" tone="muted">
              Si el correo existe, enviamos el código. Pégalo aquí junto con tu nueva contraseña (mín. 10 caracteres).
            </Text>
            <TextInput
              value={token}
              onChangeText={setToken}
              autoCapitalize="none"
              placeholder="Código de recuperación"
              placeholderTextColor={colors.contentMuted}
              className="min-h-[48px] rounded-xl border border-outline px-4 font-body text-base text-content dark:border-outline-dark dark:text-content-dark"
            />
            <TextInput
              value={newPassword}
              onChangeText={setNewPassword}
              autoCapitalize="none"
              secureTextEntry
              placeholder="Nueva contraseña (mín. 10 caracteres)"
              placeholderTextColor={colors.contentMuted}
              className="min-h-[48px] rounded-xl border border-outline px-4 font-body text-base text-content dark:border-outline-dark dark:text-content-dark"
            />
            {error ? <Text tone="error">{error}</Text> : null}
            <GradientButton
              label={busy ? 'Actualizando…' : 'Cambiar contraseña'}
              disabled={busy || !token.trim() || newPassword.length < 10}
              onPress={() => void confirmReset()}
            />
            <Button label="Volver" variant="outlined" onPress={() => setSent(false)} />
          </>
        )}
      </Card>
    </Screen>
  );
}
