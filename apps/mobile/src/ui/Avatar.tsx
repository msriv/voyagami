import { Avatar as Drawing, Style } from "@dicebear/core/lite";
import bears from "@dicebear/styles/bears.json";
import { useMemo } from "react";
import { View } from "react-native";
import { SvgXml } from "react-native-svg";

import { reporter } from "@/logging/remoteLog";
import { useTheme } from "@/theme";

let style: Style | undefined;

export interface AvatarProps {
  /** `avatarSeed` from the API, so everyone sees the same bear for the same person. */
  seed: string | undefined;
  size?: number;
  /** Color of a thin border, for avatars that overlap. */
  ring?: string;
}

/**
 * A person's avatar: a bear drawn on the phone by DiceBear (drawings are CC0). Nothing is sent
 * anywhere. Hidden from screen readers because the person's name always stands next to it.
 */
export function Avatar({ seed = "", size = 40, ring }: AvatarProps) {
  const { colors } = useTheme();
  const xml = useMemo(() => {
    try {
      style ??= new Style(bears);
      return new Drawing(style, { seed, tags: ["!mood:negative"] }).toString();
    } catch (e) {
      // An avatar sits on Home, so a drawing that fails must not take the screen down with it.
      reporter.log("warn", `avatar not drawn: ${String(e)}`);
      return null;
    }
  }, [seed]);
  return (
    <View
      testID={`avatar-${seed}`}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        backgroundColor: colors.matcha,
        ...(ring ? { borderWidth: 2, borderColor: ring } : null),
      }}
    >
      <SvgXml xml={xml} width="100%" height="100%" />
    </View>
  );
}
