import type { ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "@/theme";

import { Icon } from "./icons";
import { IconButton } from "./IconButton";
import { Scene, type SceneName } from "./motifs";
import { Text } from "./Text";
import { useLargeText } from "./useLargeText";

export interface ScreenHeaderProps {
  title: string;
  /** Under the title, such as the trip this screen belongs to. */
  subtitle?: string | undefined;
  backLabel: string;
  onBack: () => void;
  /** Icon buttons at the end of the title row. */
  actions?: ReactNode;
  /** The drawing under the title. It runs to both edges of the screen. */
  scene?: SceneName;
  /** A picture to use in place of the drawing, already as wide as its parent. */
  picture?: ReactNode;
}

/**
 * The top of every screen below the tabs: back, title, and a picture that runs edge to edge into the
 * page. It goes first inside a scroll view padded by 20.
 */
export function ScreenHeader({
  title,
  subtitle,
  backLabel,
  onBack,
  actions,
  scene,
  picture,
}: ScreenHeaderProps) {
  const { colors, radius } = useTheme();
  const large = useLargeText();
  const words = (
    <View style={large ? null : { flex: 1 }}>
      <Text variant="title" heading>
        {title}
      </Text>
      {subtitle ? <Text variant="caption">{subtitle}</Text> : null}
    </View>
  );
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <IconButton
          accessibilityLabel={backLabel}
          variant="secondary"
          onPress={onBack}
          style={{ borderRadius: radius.pill }}
        >
          <Icon name="back" color={colors.ink} />
        </IconButton>
        {large ? <View style={{ flex: 1 }} /> : words}
        {actions}
      </View>
      {large ? words : null}
      {picture || scene ? (
        <View style={{ marginHorizontal: -20 }}>
          {picture ?? (scene ? <Scene name={scene} /> : null)}
        </View>
      ) : null}
    </View>
  );
}
