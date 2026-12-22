import * as Haptics from 'expo-haptics';
import type { GestureResponderEvent } from 'react-native';
import { Pressable } from 'react-native';

import { Icon } from '@/shared/components/Icon';
import type { IconName } from '@/shared/components/Icon';
import { Text } from '@/shared/components/Text';
import { cn } from '@/shared/utils/cn';

/** Selector compacto (filtros, calidades, tema). */
type ChipProps = {
  label: string;
  icon?: IconName;
  iconColor?: string;
  iconOnly?: boolean;
  selected?: boolean;
  onPress?: (event: GestureResponderEvent) => void;
  className?: string;
};

export function Chip({
  label,
  icon,
  iconColor,
  iconOnly = false,
  selected = false,
  onPress,
  className,
}: ChipProps) {
  const handlePress = (event: GestureResponderEvent) => {
    Haptics.selectionAsync();
    onPress?.(event);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={handlePress}
      className={cn(
        'min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-full border',
        iconOnly ? 'w-11 px-0' : 'px-4',
        selected
          ? 'border-transparent bg-primary-500 dark:bg-primary-200'
          : 'border-outline bg-transparent dark:border-outline-dark',
        className,
      )}
    >
      {icon ? (
        <Icon
          name={icon}
          size={20}
          color={selected ? '#FFFFFF' : iconColor}
        />
      ) : null}
      {!iconOnly ? (
        <Text variant="label" tone={selected ? 'onPrimary' : 'default'}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}
