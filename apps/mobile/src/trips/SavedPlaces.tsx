import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import type { components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { localFirst } from "@/local/localFirst";
import { PhotoStamp } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { Text } from "@/ui";

import { kindIcon } from "./kindIcons";

export type SavedPlace = components["schemas"]["SavedPlace"];

/** The places a trip keeps without a day, read again on every visit. Undefined until they are known. */
export function useSavedPlaces(tripId: string): SavedPlace[] | undefined {
  const { api } = useAuth();
  const [places, setPlaces] = useState<SavedPlace[] | undefined>();
  useFocusEffect(
    useCallback(() => {
      let live = true;
      localFirst(
        `saved:${tripId}`,
        async () =>
          (await api.unwrap(api.GET("/v1/trips/{tripId}/saved", { params: { path: { tripId } } })))
            .places,
        (d) => {
          if (live) setPlaces(d);
        },
      ).catch(() => undefined); // an extra: the plan works without it
      return () => {
        live = false;
      };
    }, [api, tripId]),
  );
  return places;
}

/** Saved places as a row of stamps to press. Shows nothing when there are none. */
export function SavedPlaces({
  places,
  onPress,
}: {
  places: SavedPlace[] | undefined;
  onPress: (place: SavedPlace) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  if (!places || places.length === 0) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text variant="title" heading>
        {t("saved.title")}
      </Text>
      <Text variant="caption">{t("saved.hint")}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -20 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 6, gap: 12 }}
        keyboardShouldPersistTaps="handled"
      >
        {places.map((s, i) => (
          <Pressable
            key={s.id}
            accessibilityRole="button"
            accessibilityLabel={t("saved.open", { name: s.place.name ?? "" })}
            onPress={() => onPress(s)}
            style={{ width: 100, alignItems: "center", gap: 8 }}
          >
            <PhotoStamp
              photo={s.place.photo}
              icon={kindIcon(s.place.category, "pin")}
              tint={i % 2 ? colors.gold : colors.matcha}
              size={96}
              tilt={i % 2 ? 3 : -3}
            />
            <Text variant="caption" color="ink" style={{ textAlign: "center" }}>
              {s.place.name ?? ""}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
