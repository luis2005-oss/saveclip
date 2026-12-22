import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { Icon } from './Icon';
import { Text } from './Text';

type Listener = (label: string) => void;
let listener: Listener | null = null;

/** Muestra un modal compacto con check animado y texto (ej. "Guardado" o "Descargando"). */
export function showFeedbackModal(label: string) {
  listener?.(label);
}

export function FeedbackModalHost() {
  const [label, setLabel] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scale = useSharedValue(0.6);
  const checkScale = useSharedValue(0);

  useEffect(() => {
    listener = (nextLabel) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      setLabel(nextLabel);
      scale.value = 0.75;
      checkScale.value = 0;
      scale.value = withSpring(1, { damping: 14, stiffness: 180 });
      checkScale.value = withSequence(
        withTiming(1.18, { duration: 220 }),
        withSpring(1, { damping: 12, stiffness: 200 }),
      );
      timerRef.current = setTimeout(() => {
        setLabel(null);
      }, 1400);
    };
    return () => {
      listener = null;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [checkScale, scale]);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
  }));

  return (
    <Modal
      visible={Boolean(label)}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => setLabel(null)}
    >
      <Pressable
        onPress={() => setLabel(null)}
        className="flex-1 items-center justify-center bg-black/45 px-6"
      >
        <Animated.View
          style={cardStyle}
          className="min-w-[180px] items-center gap-3 rounded-3xl border border-outline bg-surface px-8 py-6 shadow-xl dark:border-outline-dark dark:bg-surface-dark"
        >
          <Animated.View
            style={iconStyle}
            className="h-14 w-14 items-center justify-center rounded-full bg-success/20"
          >
            <View className="h-11 w-11 items-center justify-center rounded-full bg-success">
              <Icon name="check" size={26} color="#FFFFFF" />
            </View>
          </Animated.View>
          <Text variant="heading" className="text-base">
            {label ?? ''}
          </Text>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}
