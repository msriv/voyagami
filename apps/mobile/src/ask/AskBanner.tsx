import { useRouter } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Text, useLargeText } from "@/ui";
import { Icon } from "@/ui/icons";

import { CardFan } from "./CardFan";
import { IDEAS } from "./ideas";

/** Ask's own spot on Home and on the trip page: what it does, and a few ideas that start it with one tap. */
export function AskBanner({ tripId, tripTitle }: { tripId: string; tripTitle: string }) {
  const { t } = useTranslation();
  const { colors, radius, hitArea } = useTheme();
  const router = useRouter();
  const large = useLargeText();
  const open = (idea?: string) =>
    router.push(`/trips/${tripId}/ask${idea ? `?idea=${idea}` : ""}` as never);
  return (
    <View
      style={{ backgroundColor: colors.gold, borderRadius: radius.card + 4, overflow: "hidden" }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("ask.banner.open", { trip: tripTitle })}
        onPress={() => open()}
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingTop: 18,
          paddingLeft: 20,
          paddingRight: large ? 20 : 8,
        }}
      >
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="display" style={{ fontSize: 25, lineHeight: 28 }}>
            {t("ask.banner.title")}
          </Text>
          <Text style={{ fontSize: 14, lineHeight: 20 }}>{t("ask.banner.body")}</Text>
        </View>
        {large ? null : <CardFan />}
      </Pressable>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 18 }}
      >
        {IDEAS.map((idea) => (
          <Pressable
            key={idea.key}
            accessibilityRole="button"
            accessibilityLabel={t("ask.banner.idea", { idea: t(`ask.ideas.${idea.key}.title`) })}
            onPress={() => open(idea.key)}
            style={({ pressed }) => ({
              minHeight: hitArea.min,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 14,
              borderRadius: radius.pill,
              backgroundColor: pressed ? colors.washi : colors.surface,
            })}
          >
            {idea.key === "surprise" ? <Icon name="sparkle" size={16} color={colors.ink} /> : null}
            <Text variant="bodyStrong" style={{ fontSize: 14 }}>
              {t(`ask.ideas.${idea.key}.title`)}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
