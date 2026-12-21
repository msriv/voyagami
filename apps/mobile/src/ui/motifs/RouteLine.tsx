import Svg, { Path } from "react-native-svg";

import { useTheme } from "@/theme";

/** A short dashed line that joins two stops in a list. Decoration only. */
export function RouteLine({ height = 26 }: { height?: number }) {
  const { colors } = useTheme();
  return (
    <Svg
      width={20}
      height={height}
      viewBox="0 0 20 26"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Path
        d="M10 1 C15 9 5 17 10 25"
        fill="none"
        stroke={colors.vermilion}
        strokeWidth={3}
        strokeLinecap="round"
        strokeDasharray="1 7"
      />
    </Svg>
  );
}
