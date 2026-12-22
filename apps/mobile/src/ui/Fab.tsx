import { Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/theme";

import { pressFeedback } from "./buttonStyles";
import { Icon, type IconName } from "./icons";
import { useReducedMotion } from "./useReducedMotion";

/** Room to leave at the end of a list so the last row can scroll clear of the button. */
export const FAB_SPACE = 96;

export interface FabProps {
  /** What it does, for screen readers: there is no visible text. */
  label: string;
  icon?: IconName;
  onPress: () => void;
}

/** The round button that floats at the bottom of a list and adds to it. One per screen. */
export function Fab({ label, icon = "plus", onPress }: FabProps) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        position: "absolute",
        right: 20,
        bottom: insets.bottom + 16,
        width: 62,
        height: 62,
        borderRadius: 31,
        backgroundColor: colors.vermilion,
        alignItems: "center",
        justifyContent: "center",
        shadowColor: colors.night,
        shadowOpacity: 0.25,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 5 },
        elevation: 6,
        ...pressFeedback(pressed, reduceMotion),
      })}
    >
      <Icon name={icon} size={28} color={colors.night} />
    </Pressable>
  );
}
