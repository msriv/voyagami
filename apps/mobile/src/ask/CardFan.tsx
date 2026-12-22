import { View } from "react-native";

import { useTheme } from "@/theme";
import { Float, Scene, Seal, WavePattern } from "@/ui";

/** Three cards held like a hand of cards: two backs and a face. Decoration, and what Ask looks like. */
export function CardFan({ size = 96 }: { size?: number }) {
  const { colors } = useTheme();
  const width = Math.round(size * 0.68);
  const card = {
    position: "absolute",
    top: size * 0.12,
    left: size * 0.36,
    width,
    height: size,
    borderRadius: size * 0.12,
    borderWidth: 3,
    borderColor: colors.white,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  } as const;
  const shift = size * 0.26;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{ width: size * 1.4, height: size * 1.26 }}
    >
      {[
        { key: "left", x: -shift, turn: "-16deg", fill: colors.indigo },
        { key: "right", x: shift, turn: "16deg", fill: colors.vermilion },
      ].map((c) => (
        <View
          key={c.key}
          style={[
            card,
            {
              backgroundColor: c.fill,
              transform: [{ translateX: c.x }, { translateY: size * 0.05 }, { rotate: c.turn }],
            },
          ]}
        >
          <WavePattern opacity={0.2} />
          <Seal size={size * 0.28} />
        </View>
      ))}
      <Float style={[card, { backgroundColor: colors.surface }]}>
        <Scene name="balloon" height={size} style={{ width }} />
      </Float>
    </View>
  );
}
