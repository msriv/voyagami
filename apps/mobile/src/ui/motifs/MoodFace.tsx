import Svg, { Circle, Path } from "react-native-svg";

import { useTheme } from "@/theme";

const faces = {
  happy: { eyes: "M12 15 v.5 M24 15 v.5", mouth: "M11 21 C14 27 22 27 25 21" },
  excited: {
    eyes: "M9 15 C11 11 13 11 15 15 M21 15 C23 11 25 11 27 15",
    mouth: "M11 20 H25 C25 29 11 29 11 20 Z",
  },
  calm: {
    eyes: "M9 15 C11 18 13 18 15 15 M21 15 C23 18 25 18 27 15",
    mouth: "M13 23 C16 25 20 25 23 23",
  },
  grateful: {
    eyes: "M9 16 C11 12 13 12 15 16 M21 16 C23 12 25 12 27 16",
    mouth: "M12 22 C15 26 21 26 24 22",
  },
  tired: { eyes: "M9 14 L15 16 M27 14 L21 16", mouth: "M14 25 C16 22 20 22 22 25" },
  meh: { eyes: "M12 15 v.5 M24 15 v.5", mouth: "M12 24 H24" },
} as const;

export type Mood = keyof typeof faces;

/** A small drawn face for a journal mood. Decoration next to the mood's name. */
export function MoodFace({ mood, size = 36 }: { mood: Mood; size?: number }) {
  const { colors } = useTheme();
  const { eyes, mouth } = faces[mood];
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      stroke={colors.ink}
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Circle cx={18} cy={18} r={16} fill={colors.gold} />
      <Path d={eyes} />
      <Path d={mouth} fill={mood === "excited" ? colors.vermilion : "none"} />
    </Svg>
  );
}
