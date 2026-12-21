import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTranslation } from "@/i18n";
import { PhotoCredit, PlacePhoto } from "@/photos/PlacePhoto";
import { useCityPhotos } from "@/photos/useCityPhotos";
import { useTheme } from "@/theme";
import { countryName, suggestedDestinations } from "@/trips/destinations";
import { Scene, type SceneName, Text, useLargeText } from "@/ui";
import { Icon } from "@/ui/icons";

const CARD_PHOTO = 132;
/** Drawn for a city that has no photo yet. */
const LANDSCAPES: SceneName[] = ["bay", "train", "balloon", "road", "camp"];

export default function ExploreScreen() {
  const { t } = useTranslation();
  const { colors, radius, hitArea } = useTheme();
  const router = useRouter();
  const cityPhoto = useCityPhotos();
  const large = useLargeText();
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const places = suggestedDestinations
    .map((d) => ({ ...d, country: countryName(d.countryCode) }))
    .filter((d) => !q || `${d.name} ${d.country}`.toLowerCase().includes(q));

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: colors.washi }}
      accessibilityLabel={t("tabs.explore")}
    >
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text variant="display" heading>
          {t("explore.title")}
        </Text>
        <View style={{ justifyContent: "center" }}>
          <TextInput
            accessibilityLabel={t("explore.searchLabel")}
            placeholder={t("explore.searchPlaceholder")}
            placeholderTextColor={colors.muted}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCorrect={false}
            style={{
              minHeight: hitArea.min,
              paddingLeft: 46,
              paddingRight: 16,
              borderRadius: radius.pill,
              borderWidth: 1,
              borderColor: colors.line,
              backgroundColor: colors.white,
              color: colors.ink,
              fontSize: 16,
            }}
          />
          <View pointerEvents="none" style={{ position: "absolute", left: 16 }}>
            <Icon name="search" size={20} color={colors.muted} />
          </View>
        </View>
        <View style={{ gap: 2 }}>
          <Text variant="title" heading>
            {t("explore.sectionTitle")}
          </Text>
          <Text variant="caption">{t("explore.sectionBody")}</Text>
        </View>
        {places.length === 0 ? (
          <View style={{ gap: 12 }}>
            <Text color="muted">{t("explore.empty")}</Text>
            <View style={{ marginHorizontal: -20 }}>
              <Scene name="map" />
            </View>
          </View>
        ) : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {places.map((d, i) => {
            const photo = cityPhoto([d]);
            return (
              <View
                key={d.name}
                style={{
                  flexGrow: 1,
                  flexBasis: large ? "100%" : "45%",
                  borderRadius: radius.card,
                  overflow: "hidden",
                  backgroundColor: colors.white,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("explore.plan", { place: d.name })}
                  onPress={() =>
                    router.push({ pathname: "/trips/new", params: { destination: d.name } })
                  }
                  style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.85 : 1 })}
                >
                  <PlacePhoto
                    photo={photo}
                    height={CARD_PHOTO}
                    small
                    credit={false}
                    fallback={LANDSCAPES[i % LANDSCAPES.length] ?? "bay"}
                    ground={colors.white}
                  />
                  <View style={{ padding: 14, paddingTop: 10 }}>
                    <Text variant="title" style={{ fontSize: 18, lineHeight: 23 }}>
                      {d.name}
                    </Text>
                    <Text variant="caption">{d.country}</Text>
                  </View>
                </Pressable>
                {photo ? (
                  <View
                    pointerEvents="box-none"
                    style={{ position: "absolute", left: 0, right: 0, top: 0, height: CARD_PHOTO }}
                  >
                    <PhotoCredit photo={photo} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
