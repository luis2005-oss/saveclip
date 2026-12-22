import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { toAppError, userMessage } from '@/core/api/errors';
import { validatePageUrl } from '@/core/security/validateUrl';
import { Icon, Text, showToast } from '@/shared/components';

/**
 * Campo compacto para pegar un enlace y abrir el flujo de calidades de `onSubmit`.
 */
export function LinkInputCard({ onSubmit, onPrewarm }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState(null);

  const paste = async () => {
    const text = await Clipboard.getStringAsync();
    if (text) {
      const trimmed = text.trim();
      setUrl(trimmed);
      setError(null);
      try {
        onPrewarm?.(validatePageUrl(trimmed));
      } catch {
        // El precalentamiento es oportunista; los errores se muestran al pulsar Analizar.
      }
    }
  };

  const analyze = () => {
    try {
      onSubmit(validatePageUrl(url));
      setError(null);
    } catch (e) {
      const message = userMessage(toAppError(e).code);
      setError(message);
      showToast(message, 'error');
    }
  };

  return (
    <View className="w-full gap-2">
      <View
        className={`min-h-[54px] flex-row items-center gap-2 rounded-full bg-white px-3 ${
          error ? 'border-2 border-error' : ''
        }`}
      >
        <Icon name="search" size={22} color="#737373" />
        <TextInput
          value={url}
          onChangeText={(text) => {
            setUrl(text);
            setError(null);
          }}
          placeholder="Pega un enlace de video"
          placeholderTextColor="#737373"
          accessibilityLabel="Enlace del video"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="go"
          onSubmitEditing={analyze}
          className="flex-1 py-3 font-body text-sm text-neutral-900"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Pegar enlace"
          onPress={paste}
          className="h-10 w-10 items-center justify-center rounded-full active:opacity-70"
        >
          <Icon name="content-paste" size={20} color="#737373" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Analizar y descargar"
          onPress={analyze}
          disabled={url.trim().length === 0}
          className="h-10 w-10 items-center justify-center rounded-full bg-primary-500 active:opacity-80 disabled:opacity-40"
        >
          <Icon name="arrow-forward" size={22} color="#FFFFFF" />
        </Pressable>
      </View>

      {error ? (
        <Text variant="caption" tone="error">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
