import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';

import { toAppError, userMessage } from '@/core/api/errors';
import { useSessionStore } from '@/features/auth/session.store';
import {
  fetchMyPaymentRequests,
  fetchPaymentCatalog,
  submitManualPaymentRequest,
} from '@/features/payments/paymentsApi';
import type { PaymentCatalog, PaymentRequestItem } from '@/features/payments/paymentsApi';
import { Button, Card, GradientButton, Header, Icon, Screen, Text, showToast } from '@/shared/components';
import { useTheme } from '@/shared/theme';
import { cn } from '@/shared/utils/cn';

function newRefCode() {
  return `SC-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

export function PremiumScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { status, user, fetchMe } = useSessionStore();
  const isPremium = user?.role === 'PREMIUM' || user?.role === 'ADMIN';

  const [catalog, setCatalog] = useState<PaymentCatalog | null>(null);
  const [requests, setRequests] = useState<PaymentRequestItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [selectedMonths, setSelectedMonths] = useState<1 | 3 | 12>(1);
  const [selectedMethod, setSelectedMethod] = useState<'YAPE' | 'PLIN' | 'TRANSFER'>('YAPE');
  const [referenceCode, setReferenceCode] = useState(newRefCode);
  const [operationNumber, setOperationNumber] = useState('');
  const [receiptBase64, setReceiptBase64] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (status !== 'authenticated') return;
    setLoading(true);
    try {
      const [cat, mine] = await Promise.all([
        fetchPaymentCatalog(),
        fetchMyPaymentRequests(),
        fetchMe(),
      ]);
      setCatalog(cat);
      setRequests(mine);
      setError(null);
    } catch (err) {
      setError(userMessage(toAppError(err).code));
    } finally {
      setLoading(false);
    }
  }, [status, fetchMe]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const selectedPlan = useMemo(
    () => catalog?.plans.find((p) => p.months === selectedMonths) ?? catalog?.plans[0] ?? null,
    [catalog, selectedMonths],
  );
  const methodInfo = useMemo(
    () => catalog?.methods.find((m) => m.method === selectedMethod) ?? catalog?.methods[0] ?? null,
    [catalog, selectedMethod],
  );

  const pickReceipt = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      base64: true,
      quality: 0.85,
    });
    if (!result.canceled && result.assets[0]?.base64) {
      setReceiptBase64(result.assets[0].base64);
      setError(null);
    }
  };

  const submit = async () => {
    if (!receiptBase64 || !operationNumber.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await submitManualPaymentRequest({
        planMonths: selectedMonths,
        method: selectedMethod,
        operationNumber: operationNumber.trim(),
        referenceCode,
        receiptBase64,
      });
      setRequests((prev) => [created, ...prev]);
      setOperationNumber('');
      setReceiptBase64(null);
      setReferenceCode(newRefCode());
      showToast('Comprobante enviado. Revisaremos tu pago pronto.', 'success');
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error
          ?.message ?? userMessage(toAppError(err).code);
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen scroll>
      <Header title="Hazte Premium" showBack />
      <View className="gap-4">
        <Card className="gap-3">
          <View className="flex-row items-center gap-3">
            <View className="h-12 w-12 items-center justify-center rounded-2xl bg-primary-500/15">
              <Icon name="workspace-premium" size={28} color="#FF4757" />
            </View>
            <View className="flex-1">
              <Text variant="heading">SaveClip Premium</Text>
              <Text variant="caption" tone="muted">
                1080p, 2K, 4K · Audio 320 kbps · TikTok y WhatsApp
              </Text>
            </View>
          </View>
          {isPremium ? (
            <Text variant="caption" tone="muted">
              Plan {user?.role} activo
              {user?.premiumUntil
                ? ` hasta ${new Date(user.premiumUntil).toLocaleDateString('es-PE')}`
                : ''}
              . Si envías otro pago, el tiempo se sumará a tu fecha actual.
            </Text>
          ) : null}
        </Card>

        {status !== 'authenticated' ? (
          <Card className="gap-3">
            <Text tone="muted">Inicia sesión para elegir un plan y subir tu comprobante.</Text>
            <GradientButton label="Iniciar sesión" onPress={() => router.push('/(auth)/login')} />
          </Card>
        ) : loading && !catalog ? (
          <View className="items-center py-8">
            <ActivityIndicator size="large" color="#FF4757" />
          </View>
        ) : catalog ? (
          <>
            <Card className="gap-3">
              <Text variant="heading">1. Elige tu plan (PEN)</Text>
              <View className="flex-row gap-2">
                {catalog.plans.map((p) => {
                  const active = p.months === selectedMonths;
                  return (
                    <Pressable
                      key={p.months}
                      onPress={() => setSelectedMonths(p.months)}
                      className={cn(
                        'flex-1 items-center rounded-2xl border py-3',
                        active
                          ? 'border-primary-500 bg-primary-500/15'
                          : 'border-outline dark:border-outline-dark',
                      )}
                    >
                      <Text variant="label">{p.label}</Text>
                      <Text variant="heading" className="text-primary-500">
                        S/ {p.amountPen}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text variant="heading" className="pt-2">
                2. Método de pago
              </Text>
              <View className="flex-row gap-2">
                {catalog.methods.map((m) => {
                  const active = m.method === selectedMethod;
                  return (
                    <Pressable
                      key={m.method}
                      onPress={() => setSelectedMethod(m.method)}
                      className={cn(
                        'flex-1 items-center rounded-2xl border py-2.5',
                        active
                          ? 'border-primary-500 bg-primary-500/15'
                          : 'border-outline dark:border-outline-dark',
                      )}
                    >
                      <Text variant="label" className="text-xs">
                        {m.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {methodInfo && selectedPlan ? (
                <View className="gap-1.5 rounded-2xl bg-background p-3 dark:bg-background-dark">
                  <Text variant="label">Titular: {methodInfo.holderName}</Text>
                  {methodInfo.bankName ? <Text variant="caption">Banco: {methodInfo.bankName}</Text> : null}
                  <Text variant="caption">Número / Cuenta: {methodInfo.accountNumber}</Text>
                  {methodInfo.cci ? <Text variant="caption">CCI: {methodInfo.cci}</Text> : null}
                  <Text variant="caption">Monto exacto: S/ {selectedPlan.amountPen}.00</Text>
                  <Pressable
                    onPress={() => {
                      void Clipboard.setStringAsync(referenceCode);
                      showToast('Código copiado', 'success');
                    }}
                    className="mt-1 flex-row items-center gap-2"
                  >
                    <Text variant="label" className="text-primary-500">
                      Glosa / Referencia: {referenceCode}
                    </Text>
                    <Icon name="content-copy" size={14} color="#FF4757" />
                  </Pressable>
                </View>
              ) : null}

              <Text variant="heading" className="pt-2">
                3. Sube tu comprobante
              </Text>
              <TextInput
                value={operationNumber}
                onChangeText={setOperationNumber}
                placeholder="Número de operación"
                placeholderTextColor={colors.contentMuted}
                className="min-h-[48px] rounded-xl border border-outline px-4 font-body text-base text-content dark:border-outline-dark dark:text-content-dark"
              />
              <Button
                label={receiptBase64 ? 'Captura seleccionada ✓ (Cambiar)' : 'Seleccionar captura'}
                variant="outlined"
                onPress={() => void pickReceipt()}
              />
              {error ? <Text tone="error">{error}</Text> : null}
              <GradientButton
                label={submitting ? 'Enviando…' : 'Enviar comprobante'}
                disabled={submitting || !receiptBase64 || operationNumber.trim().length < 4}
                onPress={() => void submit()}
              />
            </Card>

            {requests.length > 0 ? (
              <Card className="gap-3">
                <Text variant="heading">Tus solicitudes</Text>
                {requests.map((r) => (
                  <View
                    key={r.id}
                    className="gap-1 rounded-xl border border-outline p-3 dark:border-outline-dark"
                  >
                    <Text variant="label">
                      {r.planMonths} mes(es) · S/ {r.amountPen} · {r.method} ({r.operationNumber})
                    </Text>
                    <Text variant="caption" tone="muted">
                      Ref: {r.referenceCode} · Estado:{' '}
                      {r.status === 'APPROVED'
                        ? 'Aprobado'
                        : r.status === 'REJECTED'
                          ? `Rechazado (${r.rejectReason ?? 'sin motivo'})`
                          : 'Pendiente de revisión'}
                    </Text>
                  </View>
                ))}
              </Card>
            ) : null}
          </>
        ) : error ? (
          <Card className="gap-3">
            <Text tone="error">{error}</Text>
            <Button label="Reintentar" onPress={() => void load()} />
          </Card>
        ) : null}
      </View>
    </Screen>
  );
}
