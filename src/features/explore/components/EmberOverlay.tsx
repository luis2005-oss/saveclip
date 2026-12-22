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

type OrnamentProps = {
  left: `${number}%`;
  top: `${number}%`;
  size: number;
  color: string;
  glow: string;
  delay: number;
  duration: number;
};

function Ornament({ left, top, size, color, glow, delay, duration }: OrnamentProps) {
  const pulse = useSharedValue(0);

  useEffect(() => {
    pulse.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        false,
      ),
    );
  }, [delay, duration, pulse]);

  const style = useAnimatedStyle(() => ({
    opacity: 0.65 + 0.35 * pulse.value,
    transform: [{ scale: 0.94 + 0.1 * pulse.value }],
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
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          shadowColor: glow,
          shadowOffset: { width: 0, height: 0 },
          shadowOpacity: 0.9,
          shadowRadius: size * 0.7,
          elevation: 4,
          borderWidth: 1,
          borderColor: 'rgba(255, 255, 255, 0.35)',
        },
        style,
      ]}
    >
      <View
        style={{
          position: 'absolute',
          top: size * 0.18,
          left: size * 0.22,
          width: size * 0.28,
          height: size * 0.28,
          borderRadius: size,
          backgroundColor: 'rgba(255, 255, 255, 0.65)',
        }}
      />
    </Animated.View>
  );
}

type SparkleProps = {
  left: `${number}%`;
  top: `${number}%`;
  size: number;
  delay: number;
  duration: number;
};

function TwinkleLight({ left, top, size, delay, duration }: SparkleProps) {
  const glow = useSharedValue(0);

  useEffect(() => {
    glow.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration, easing: Easing.inOut(Easing.quad) }),
          withTiming(0, { duration, easing: Easing.inOut(Easing.quad) }),
        ),
        -1,
        false,
      ),
    );
  }, [delay, duration, glow]);

  const style = useAnimatedStyle(() => ({
    opacity: 0.25 + 0.7 * glow.value,
    transform: [{ scale: 0.8 + 0.35 * glow.value }],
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
          height: size,
          borderRadius: size / 2,
          backgroundColor: '#FFF3C4',
          shadowColor: '#FFD166',
          shadowOffset: { width: 0, height: 0 },
          shadowOpacity: 1,
          shadowRadius: size * 1.4,
        },
        style,
      ]}
    />
  );
}

const ORNAMENTS: OrnamentProps[] = [
  { left: '14%', top: '14%', size: 13, color: '#E63946', glow: '#FF4D6D', delay: 0, duration: 1600 },
  { left: '28%', top: '10%', size: 11, color: '#FFB703', glow: '#FFD166', delay: 300, duration: 1900 },
  { left: '43%', top: '17%', size: 14, color: '#E63946', glow: '#FF4D6D', delay: 600, duration: 1700 },
  { left: '59%', top: '11%', size: 12, color: '#2EC4B6', glow: '#80FFDB', delay: 200, duration: 2100 },
  { left: '74%', top: '16%', size: 13, color: '#FFB703', glow: '#FFD166', delay: 500, duration: 1800 },
  { left: '85%', top: '12%', size: 11, color: '#E63946', glow: '#FF4D6D', delay: 800, duration: 2000 },
  { left: '21%', top: '24%', size: 11, color: '#FFB703', glow: '#FFD166', delay: 450, duration: 2200 },
  { left: '67%', top: '25%', size: 12, color: '#E63946', glow: '#FF4D6D', delay: 750, duration: 1950 },
];

const LIGHTS: SparkleProps[] = [
  { left: '10%', top: '9%', size: 5, delay: 100, duration: 1100 },
  { left: '22%', top: '18%', size: 4, delay: 500, duration: 1300 },
  { left: '36%', top: '12%', size: 5, delay: 250, duration: 1000 },
  { left: '51%', top: '9%', size: 4, delay: 700, duration: 1400 },
  { left: '64%', top: '19%', size: 5, delay: 400, duration: 1200 },
  { left: '79%', top: '9%', size: 4, delay: 900, duration: 1100 },
  { left: '89%', top: '20%', size: 5, delay: 300, duration: 1350 },
  { left: '47%', top: '25%', size: 4, delay: 650, duration: 1250 },
];

/**
 * Decoración navideña sutil (esferas/frutos y lucecitas titilantes) sobre el árbol del banner,
 * sin mover ni redimensionar la imagen de fondo.
 */
export function EmberOverlay() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {LIGHTS.map((light, i) => (
        <TwinkleLight key={`l-${i}`} {...light} />
      ))}
      {ORNAMENTS.map((ornament, i) => (
        <Ornament key={`o-${i}`} {...ornament} />
      ))}
    </View>
  );
}
