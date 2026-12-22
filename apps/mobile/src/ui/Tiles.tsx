import { Pressable, View } from "react-native";

import { useTheme } from "@/theme";

import { pressFeedback } from "./buttonStyles";
import { Icon, type IconName } from "./icons";
import { RiseIn } from "./motion";
import { Text } from "./Text";
import { useLargeText } from "./useLargeText";
import { useReducedMotion } from "./useReducedMotion";

export interface Tile {
  key: string;
  /** The short word under the icon. */
  label: string;
  /** Says more than the short word, for screen readers. */
  accessibilityLabel?: string;
  icon: IconName;
  busy?: boolean;
  onPress: () => void;
}

/** Coloured icon tiles in rows, each with a word under it. For a handful of places to go or things to add. */
export function Tiles({ tiles, columns = 4 }: { tiles: Tile[]; columns?: 3 | 4 }) {
  const { colors, hitArea } = useTheme();
  const reduceMotion = useReducedMotion();
  const across = useLargeText() ? 2 : columns;
  const fills = [colors.matcha, colors.gold, colors.surface];
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 14 }}>
      {tiles.map((tile, i) => (
        <RiseIn
          key={tile.key}
          delay={i * 35}
          style={{ width: `${100 / across}%`, alignItems: "center" }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tile.accessibilityLabel ?? tile.label}
            accessibilityState={{ disabled: Boolean(tile.busy), busy: Boolean(tile.busy) }}
            disabled={tile.busy}
            onPress={tile.onPress}
            style={({ pressed }) => ({
              alignItems: "center",
              gap: 6,
              minHeight: hitArea.min,
              paddingHorizontal: 4,
              ...pressFeedback(pressed, reduceMotion),
            })}
          >
            <View
              style={{
                width: 58,
                height: 58,
                borderRadius: 20,
                backgroundColor: fills[i % fills.length],
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name={tile.icon} color={colors.ink} />
            </View>
            <Text variant="caption" color="ink" style={{ textAlign: "center" }}>
              {tile.label}
            </Text>
          </Pressable>
        </RiseIn>
      ))}
    </View>
  );
}
