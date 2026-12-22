import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Text, useLargeText } from "@/ui";

const TABS = ["overview", "itinerary", "money", "journal"] as const;

/** The trip's main pages in one strip. The trip page is the first of them. */
export function TripTabs({ tripId }: { tripId: string }) {
  const { t } = useTranslation();
  const { colors, hitArea, radius } = useTheme();
  const router = useRouter();
  const large = useLargeText();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: large ? "wrap" : "nowrap",
        padding: 4,
        borderRadius: large ? 26 : radius.pill,
        backgroundColor: colors.surface,
      }}
    >
      {TABS.map((key) => {
        const here = key === "overview";
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={t(`trip.${key}`)}
            accessibilityState={{ selected: here }}
            onPress={() => (here ? undefined : router.push(`/trips/${tripId}/${key}` as never))}
            style={({ pressed }) => ({
              flexGrow: 1,
              flexBasis: large ? "45%" : 0,
              minHeight: hitArea.min,
              paddingHorizontal: 2,
              borderRadius: radius.pill,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: here ? colors.night : pressed ? colors.washi : "transparent",
            })}
          >
            <Text
              variant="caption"
              color={here ? "white" : "ink"}
              style={{ fontWeight: "800", textAlign: "center" }}
            >
              {t(`trip.${key}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
