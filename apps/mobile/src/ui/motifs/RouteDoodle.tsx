import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { useTheme } from "@/theme";

import { Float } from "../motion";
import { Seal } from "./Seal";

export interface RouteDoodleProps {
  /** Drawn width; the height follows at about a third of it. */
  width?: number;
  /** Lighter strokes for use on indigo. */
  onDark?: boolean;
}

/** A hand-drawn route: three stops joined by a dashed line, with the seal flying off the end. Decoration only. */
export function RouteDoodle({ width = 280, onDark = false }: RouteDoodleProps) {
  const { colors } = useTheme();
  const height = Math.round(width * 0.36);
  const line = onDark ? "rgba(255,255,255,0.7)" : colors.link;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width, height }}
    >
      <Svg width={width} height={height} viewBox="0 0 280 100">
        <Path
          d="M18 78 C 60 20, 100 96, 140 58 S 210 18, 238 34"
          fill="none"
          stroke={line}
          strokeWidth={3}
          strokeLinecap="round"
          strokeDasharray="2 9"
        />
        {(
          [
            [18, 78, colors.vermilion],
            [92, 66, colors.goldBright],
            [140, 58, colors.matchaBright],
          ] as const
        ).map(([cx, cy, fill]) => (
          <Circle
            key={cx}
            cx={cx}
            cy={cy}
            r={8}
            fill={fill}
            stroke={onDark ? colors.indigo : colors.ink}
            strokeWidth={2.5}
          />
        ))}
      </Svg>
      <Float style={{ position: "absolute", right: 0, top: 0 }}>
        <Seal size={Math.max(24, Math.round(width * 0.15))} />
      </Float>
    </View>
  );
}
