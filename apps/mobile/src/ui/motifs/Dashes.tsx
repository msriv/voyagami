import { View } from "react-native";
import Svg, { Line } from "react-native-svg";

/**
 * A dashed line across, or down with `vertical`, like a ticket's tear line. Drawn, because Android
 * cannot dash one side of a border. Decoration only.
 */
export function Dashes({ color, vertical = false }: { color: string; vertical?: boolean }) {
  const end = vertical ? { x1: 1, x2: 1, y1: 0, y2: "100%" } : { x1: 0, x2: "100%", y1: 1, y2: 1 };
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={vertical ? { width: 2, overflow: "hidden" } : { height: 2, overflow: "hidden" }}
    >
      <Svg width="100%" height="100%" style={{ position: "absolute" }}>
        <Line {...end} stroke={color} strokeWidth={2} strokeDasharray="5 5" />
      </Svg>
    </View>
  );
}
