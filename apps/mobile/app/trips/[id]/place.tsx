import { formatDate, formatTime } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, Share, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { PlacePhoto } from "@/photos/PlacePhoto";
import type { Photo } from "@/photos/useCityPhotos";
import { opensOn, weekdayOf } from "@/places/hours";
import { SaveButton } from "@/places/SaveButton";
import { useTheme } from "@/theme";
import { addCatalogPlace, type CatalogPlaceLike } from "@/trips/addCatalogPlace";
import { SetDates } from "@/trips/SetDates";
import { isoToDate } from "@/trips/dates";
import { useSaves } from "@/trips/useSaves";
import { Button, Card, IconButton, Text, useLargeText } from "@/ui";
import { Icon } from "@/ui/icons";

interface Place extends CatalogPlaceLike {
  id: string;
  photos: Photo[];
  sources: { source: string }[];
  openingHours?: { day: (typeof DAYS)[number]; open: string; close: string }[];
  story?: components["schemas"]["PlaceStory"];
}

const REASONS = ["style", "quality", "distance", "popularity"] as const;

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

type State =
  { kind: "loading" } | { kind: "ready"; place: Place } | { kind: "notFound" } | { kind: "error" };

/** One catalogue place: photos with credits, where the details came from, map, share, add to the trip. */
export default function PlaceScreen() {
  const { t } = useTranslation();
  const { colors, radius, hitArea } = useTheme();
  const large = useLargeText();
  const { api } = useAuth();
  const { units } = useProfile();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const router = useRouter();
  const { id, placeId, date, reasons } = useLocalSearchParams<{
    id: string;
    placeId: string;
    date?: string;
    /** Why picks chose it, separated by commas. */
    reasons?: string;
  }>();
  const { saved, toggle } = useSaves(id);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [note, setNote] = useState<string | undefined>();
  const [noDates, setNoDates] = useState(false);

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
    setNoDates(false);
    try {
      if (await addCatalogPlace(api, id, p, date)) setNote(t("place.added"));
      else setNoDates(true);
    } catch {
      setNote(t("place.addError"));
    }
  }

  async function save(p: Place) {
    const now = await toggle(p.id);
    setNote(
      now === undefined
        ? t("picks.saveError")
        : t(now ? "picks.saved" : "picks.unsaved", { name: p.name }),
    );
  }

  const why = REASONS.filter((r) => reasons?.split(",").includes(r));

  const clock = (hhmm: string) =>
    formatTime(new Date(`1970-01-01T${hhmm}:00Z`), locale, { timeZone: "UTC", clock: units.clock });

  const place = state.kind === "ready" ? state.place : undefined;
  const sourceNames = place ? [...new Set(place.sources.map((s) => s.source))].join(", ") : "";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ margin: -20, marginBottom: 0 }}>
          <PlacePhoto
            photo={place ? (place.photos[0] ?? null) : undefined}
            height={300}
            fallback="market"
            ground={colors.washi}
          />
          <View
            pointerEvents="box-none"
            style={{
              position: "absolute",
              top: 16,
              left: 20,
              right: 20,
              flexDirection: "row",
              justifyContent: "space-between",
            }}
          >
            <IconButton
              accessibilityLabel={t("place.back")}
              variant="secondary"
              onPress={() => router.back()}
            >
              <Icon name="back" color={colors.ink} />
            </IconButton>
            {place ? (
              <SaveButton
                name={place.name}
                saved={saved(place.id)}
                onPress={() => void save(place)}
              />
            ) : null}
          </View>
        </View>
        {place ? (
          <View style={{ gap: 4 }}>
            <Text variant={large ? "title" : "display"} heading>
              {place.name}
            </Text>
            <Text variant="caption">
              {[t(`picks.groups.${place.group}`), place.address].filter(Boolean).join(" · ")}
            </Text>
          </View>
        ) : null}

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
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <Button
                label={t("place.add")}
                icon="plus"
                style={{ flexGrow: 1, flexBasis: large ? "100%" : 150 }}
                onPress={() => void add(place)}
              />
              <IconButton
                accessibilityLabel={t("place.askCrew")}
                variant="secondary"
                onPress={() =>
                  router.push({
                    pathname: "/trips/[id]/polls",
                    params: { id, ask: t("place.askQuestion", { name: place.name }) },
                  })
                }
              >
                <Icon name="poll" color={colors.ink} />
              </IconButton>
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
            {noDates ? (
              <SetDates tripId={id} note={t("place.noDay")} onReturn={() => void add(place)} />
            ) : null}
            {date && opensOn(place.openingHours, [date]) === false ? (
              <View
                style={{ borderRadius: radius.card, padding: 16, backgroundColor: colors.gold }}
              >
                <Text variant="bodyStrong">
                  {t("place.closedThatDay", {
                    date: formatDate(isoToDate(date), locale, { timeZone: "UTC" }),
                  })}
                </Text>
              </View>
            ) : null}
            {place.story ? (
              <Card style={{ gap: 6 }}>
                <Text variant="title" heading>
                  {place.story.hook}
                </Text>
                <Text>{place.story.text}</Text>
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={t("ask.sourceOpen", { source: place.story.source })}
                  onPress={() => void Linking.openURL(place.story?.url ?? "")}
                  style={{ minHeight: hitArea.min, justifyContent: "center", marginBottom: -8 }}
                >
                  <Text variant="caption" style={{ textDecorationLine: "underline" }}>
                    {t("ask.source", {
                      source: place.story.source,
                      licence: place.story.licence,
                    })}
                  </Text>
                </Pressable>
              </Card>
            ) : null}
            {why.length > 0 ? (
              <View
                style={{
                  gap: 6,
                  borderRadius: radius.card,
                  padding: 16,
                  backgroundColor: colors.matcha,
                }}
              >
                <Text variant="bodyStrong" heading>
                  {t("place.why")}
                </Text>
                {why.map((r) => (
                  <View key={r} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Icon name="check" size={16} color={colors.ink} />
                    <Text style={{ flexShrink: 1 }}>{t(`picks.reasons.${r}`)}</Text>
                  </View>
                ))}
              </View>
            ) : null}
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
                    <Text
                      key={day}
                      variant={date && weekdayOf(date) === day ? "bodyStrong" : "body"}
                    >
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
