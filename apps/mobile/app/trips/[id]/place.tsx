import { formatTime } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, ScrollView, Share, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { PlacePhoto } from "@/photos/PlacePhoto";
import type { Photo } from "@/photos/useCityPhotos";
import { useTheme } from "@/theme";
import { addCatalogPlace, type CatalogPlaceLike } from "@/trips/addCatalogPlace";
import { Button, Card, IconButton, ScreenHeader, Text } from "@/ui";
import { Icon } from "@/ui/icons";

interface Place extends CatalogPlaceLike {
  id: string;
  photos: Photo[];
  sources: { source: string }[];
  openingHours?: { day: (typeof DAYS)[number]; open: string; close: string }[];
}

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

type State =
  { kind: "loading" } | { kind: "ready"; place: Place } | { kind: "notFound" } | { kind: "error" };

/** One catalogue place: photos with credits, where the details came from, map, share, add to the trip. */
export default function PlaceScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const { api } = useAuth();
  const { units } = useProfile();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const router = useRouter();
  const { id, placeId, date } = useLocalSearchParams<{
    id: string;
    placeId: string;
    date?: string;
  }>();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [note, setNote] = useState<string | undefined>();

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const place = await api.unwrap(
        api.GET("/v1/places/{placeId}", { params: { path: { placeId } } }),
      );
      setState({ kind: "ready", place });
    } catch (e) {
      setState({ kind: e instanceof ApiError && e.code === "not_found" ? "notFound" : "error" });
    }
  }, [api, placeId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function add(p: Place) {
    setNote(undefined);
    try {
      setNote(t((await addCatalogPlace(api, id, p, date)) ? "place.added" : "place.noDay"));
    } catch {
      setNote(t("place.addError"));
    }
  }

  const clock = (hhmm: string) =>
    formatTime(new Date(`1970-01-01T${hhmm}:00Z`), locale, { timeZone: "UTC", clock: units.clock });

  const place = state.kind === "ready" ? state.place : undefined;
  const sourceNames = place ? [...new Set(place.sources.map((s) => s.source))].join(", ") : "";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <ScreenHeader
          title={place?.name ?? ""}
          subtitle={place?.address}
          backLabel={t("place.back")}
          onBack={() => router.back()}
          picture={
            <PlacePhoto
              photo={place ? (place.photos[0] ?? null) : undefined}
              height={240}
              fallback="market"
              ground={colors.washi}
            />
          }
        />

        {state.kind === "loading" ? <Text color="muted">{t("place.loading")}</Text> : null}
        {state.kind === "notFound" ? <Text>{t("place.notFound")}</Text> : null}
        {state.kind === "error" ? (
          <Card>
            <Text accessibilityLiveRegion="polite">{t("place.loadError")}</Text>
            <Button label={t("place.retry")} variant="secondary" onPress={() => void load()} />
          </Card>
        ) : null}

        {place ? (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Button
                label={t("place.add")}
                icon="plus"
                style={{ flex: 1 }}
                onPress={() => void add(place)}
              />
              <IconButton
                accessibilityLabel={t("place.openMap")}
                variant="secondary"
                onPress={() =>
                  void Linking.openURL(
                    `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`,
                  )
                }
              >
                <Icon name="map" color={colors.ink} />
              </IconButton>
              <IconButton
                accessibilityLabel={t("place.share")}
                variant="secondary"
                onPress={() =>
                  void Share.share({
                    message: [place.name, place.address].filter(Boolean).join(", "),
                  })
                }
              >
                <Icon name="share" color={colors.ink} />
              </IconButton>
            </View>
            {note ? <Text accessibilityLiveRegion="polite">{note}</Text> : null}
            {place.photos.slice(1).map((photo) => (
              <PlacePhoto
                key={photo.url}
                photo={photo}
                height={190}
                style={{ borderRadius: radius.card }}
              />
            ))}
            {place.openingHours ? (
              <Card style={{ gap: 4 }}>
                <Text variant="bodyStrong" heading>
                  {t("place.hours")}
                </Text>
                {DAYS.map((day) => {
                  const spans = place.openingHours?.filter((p) => p.day === day) ?? [];
                  return (
                    <Text key={day}>
                      {t("place.dayHours", {
                        day: t(`place.days.${day}`),
                        hours: spans.length
                          ? spans
                              .map((p) =>
                                t("place.span", { open: clock(p.open), close: clock(p.close) }),
                              )
                              .join(", ")
                          : t("place.closed"),
                      })}
                    </Text>
                  );
                })}
              </Card>
            ) : null}
            {sourceNames ? (
              <Text variant="caption" color="muted">
                {t("place.sources", { names: sourceNames })}
              </Text>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
