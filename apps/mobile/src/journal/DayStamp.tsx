import { useWindowDimensions, View } from "react-native";

import { useTheme } from "@/theme";
import { Text } from "@/ui";

/** A round postmark for a journal day. Decoration: the date and the place are written beside it. */
export function DayStamp({ place, code, date }: { place: string; code: string; date: string }) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const size = 90 * Math.max(1, fontScale);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 3,
        borderColor: colors.indigo,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 10,
        transform: [{ rotate: "-12deg" }],
      }}
    >
      <Text
        variant="bodyStrong"
        color="indigo"
        numberOfLines={1}
        style={{ fontSize: 10, lineHeight: 14, letterSpacing: 0.5 }}
      >
        {place.toUpperCase()}
      </Text>
      <Text variant="display" color="indigo" style={{ fontSize: 24, lineHeight: 26 }}>
        {code}
      </Text>
      <Text variant="bodyStrong" color="indigo" style={{ fontSize: 11, lineHeight: 15 }}>
        {date}
      </Text>
    </View>
  );
}
