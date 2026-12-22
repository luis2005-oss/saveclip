import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

type WispProps = {
  left: `${number}%`;
  top: `${number}%`;
  size: number;
  delay: number;
  duration: number;
  peakOpacity: number;
};

function FlameWisp({ left, top, size, delay, duration, peakOpacity }: WispProps) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: duration * 0.9, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        false,
      ),
    );
  }, [delay, duration, progress]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: peakOpacity * (0.35 + 0.65 * progress.value),
    transform: [
      { translateY: -8 * progress.value },
      { scale: 0.92 + 0.14 * progress.value },
    ],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left,
          top,
          width: size,
          height: size * 1.35,
          borderRadius: size,
          overflow: 'hidden',
        },
        animatedStyle,
      ]}
    >
      <LinearGradient
        colors={['rgba(255, 200, 87, 0.75)', 'rgba(255, 94, 58, 0.45)', 'rgba(255, 71, 87, 0)']}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

const WISPS: WispProps[] = [
  { left: '12%', top: '14%', size: 68, delay: 0, duration: 1900, peakOpacity: 0.28 },
  { left: '34%', top: '10%', size: 84, delay: 400, duration: 2300, peakOpacity: 0.24 },
  { left: '58%', top: '16%', size: 74, delay: 800, duration: 2100, peakOpacity: 0.26 },
  { left: '76%', top: '12%', size: 62, delay: 250, duration: 1800, peakOpacity: 0.25 },
  { left: '22%', top: '24%', size: 54, delay: 650, duration: 2500, peakOpacity: 0.2 },
  { left: '66%', top: '26%', size: 58, delay: 950, duration: 2200, peakOpacity: 0.2 },
];

/**
 * Efecto sutil de brasas / llamas bajas sobre el follaje del banner sin mover ni redimensionar la imagen.
 */
export function EmberOverlay() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {WISPS.map((wisp, index) => (
        <FlameWisp key={index} {...wisp} />
      ))}
    </View>
  );
}
