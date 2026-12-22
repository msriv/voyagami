import { Linking, Pressable, View } from "react-native";

import type { components } from "@voyagami/api-client";

import { useTranslation } from "@/i18n";
import { PlacePhoto } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { Seal, type SceneName, Text, WavePattern } from "@/ui";
import { Icon } from "@/ui/icons";

export type Find = components["schemas"]["AskDraftItem"] & { day: number };

/** What a card shows when the place has no photo we may use. */
const scenes: Record<string, SceneName> = {
  see: "map",
  eat: "market",
  do: "balloon",
  shop: "market",
  nightlife: "chat",
};

/**
 * One place Ask found: its photo, the most surprising thing about it, the true story behind that with
 * its source, and why it suits this person. A place we know nothing about shows its name and no story.
 */
export function FindCard({ find, photoHeight }: { find: Find; photoHeight: number }) {
  const { t } = useTranslation();
  const { colors, radius, hitArea } = useTheme();
  const { story } = find;
  const kind = find.group ? t(`ask.groups.${find.group}`) : undefined;
  const where = [story ? undefined : kind, find.city].filter(Boolean).join(t("ask.dot"));
  return (
    <View
      style={{ backgroundColor: colors.surface, borderRadius: radius.card + 6, overflow: "hidden" }}
    >
      <PlacePhoto
        photo={find.photo ?? null}
        height={photoHeight}
        fallback={scenes[find.group ?? "see"] ?? "map"}
        ground={colors.surface}
      />
      {find.wildCard ? (
        <View
          style={{
            position: "absolute",
            top: 16,
            left: 16,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            backgroundColor: colors.gold,
            borderRadius: radius.pill,
            paddingHorizontal: 12,
            paddingVertical: 6,
          }}
        >
          <Icon name="sparkle" size={14} color={colors.ink} />
          <Text variant="caption" color="ink" style={{ fontWeight: "800" }}>
            {t("ask.wildCard")}
          </Text>
        </View>
      ) : null}
      <View style={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 18, gap: 10 }}>
        <View style={{ gap: 4 }}>
          <Text variant="display" heading style={{ fontSize: 27, lineHeight: 30 }}>
            {story ? story.hook : find.name}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 5 }}>
            <View style={{ paddingTop: 3 }}>
              <Icon name="pin" size={15} color={colors.muted} />
            </View>
            <Text color="muted" style={{ flexShrink: 1, fontSize: 14, lineHeight: 20 }}>
              {[story ? find.name : undefined, where].filter(Boolean).join(t("ask.dot"))}
            </Text>
          </View>
        </View>
        {story ? <Text>{story.text}</Text> : null}
        {find.note ? (
          <View
            style={{
              backgroundColor: colors.matcha,
              borderRadius: radius.button,
              paddingHorizontal: 14,
              paddingVertical: 10,
            }}
          >
            <Text variant="caption" color="ink" style={{ fontWeight: "800" }}>
              {t("ask.why")}
            </Text>
            <Text style={{ fontSize: 15, lineHeight: 21 }}>{find.note}</Text>
          </View>
        ) : null}
        {story ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t("ask.sourceOpen", { source: story.source })}
            onPress={() => void Linking.openURL(story.url)}
            style={{ minHeight: hitArea.min, justifyContent: "center", marginBottom: -10 }}
          >
            <Text variant="caption" style={{ textDecorationLine: "underline" }}>
              {t("ask.source", { source: story.source, licence: story.licence })}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** The back of the wild card. The whole card is the button that turns it over. */
export function CardBack({ onTurn, height }: { onTurn: () => void; height: number }) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t("ask.wildCard")}. ${t("ask.turn")}`}
      onPress={onTurn}
      style={{
        minHeight: height,
        backgroundColor: colors.indigo,
        borderRadius: radius.card + 6,
        borderWidth: 8,
        borderColor: colors.white,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        padding: 24,
      }}
    >
      <WavePattern opacity={0.16} />
      <Seal size={92} />
      <Text variant="display" color="goldBright" style={{ textAlign: "center" }}>
        {t("ask.wildCard")}
      </Text>
      <Text color="white" style={{ textAlign: "center" }}>
        {t("ask.wildCardBody")}
      </Text>
      <Text
        variant="bodyStrong"
        color="white"
        style={{ textAlign: "center", textDecorationLine: "underline" }}
      >
        {t("ask.turn")}
      </Text>
    </Pressable>
  );
}
