import { NetworkError } from "@voyagami/api-client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { announceAdded, undoPlaces } from "@/trips/added";
import { sameDestination } from "@/trips/destinations";
import { emptyDays, type Gap } from "@/trips/gaps";
import { StopsField, toDestination, type PickedStop } from "@/trips/StopsField";
import type { Trip } from "@/trips/summary";
import { Button, Card, ScreenHeader, Text } from "@/ui";

/** Changes where the trip goes, with the search New trip has. The plan and the bookings stay as they are. */
export default function TripPlacesScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [trip, setTrip] = useState<Trip | undefined>();
  const [failed, setFailed] = useState(false);
  const [stops, setStops] = useState<PickedStop[]>([]);
  const [gaps, setGaps] = useState<Gap[] | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const fieldY = useRef(0);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const params = { path: { tripId: id } };
      const [got, plan] = await Promise.all([
        api.unwrap(api.GET("/v1/trips/{tripId}", { params })),
        // Only the suggestions use it, so the screen works without.
        api.unwrap(api.GET("/v1/trips/{tripId}/stops", { params })).catch(() => ({ stops: [] })),
      ]);
      setGaps(emptyDays(got.dates, plan.stops));
      setTrip(got);
      setStops(got.destinations);
    } catch {
      setFailed(true);
    }
  }, [api, id]);

  useEffect(() => {
    void load();
  }, [load]);

  // The trip keeps its clock while any of its places is on it. After that it takes the first one's.
  const clock =
    trip && !stops.some((s) => s.timeZone === trip.timeZone)
      ? (stops.find((s) => !s.severalTimeZones) ?? stops[0])
      : undefined;

  async function save() {
    if (!trip) return;
    if (stops.length === 0) return setError(t("newTrip.errors.noStops"));
    setBusy(true);
    setError(undefined);
    try {
      const saved = await api.unwrap(
        api.PATCH("/v1/trips/{tripId}", {
          params: { path: { tripId: id } },
          body: {
            destinations: stops.map(toDestination),
            ...(clock ? { timeZone: clock.timeZone } : null),
          },
        }),
      );
      const lacking = (from: PickedStop[], list: PickedStop[]) =>
        list.filter((d) => !from.some((x) => sameDestination(x, d)));
      const [added, another] = lacking(trip.destinations, stops);
      const removed = lacking(stops, trip.destinations).length > 0;
      if (added || removed) {
        const name = added && !another && !removed ? added.name : undefined;
        announceAdded({
          tripId: id,
          message: name ? t("added.place", { name }) : t("added.places"),
          undone: name ? t("added.placeUndone", { name }) : t("added.placesUndone"),
          undo: () => undoPlaces(api, trip, saved),
        });
      }
      router.back();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "trip.errors.offline" : "trip.errors.generic"));
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 20, gap: 20 }}
        >
          <ScreenHeader
            title={t("tripPlaces.title")}
            subtitle={trip?.title}
            backLabel={t("tripPlaces.back")}
            onBack={() => router.back()}
            scene="map"
          />
          {failed ? (
            <Card>
              <Text accessibilityLiveRegion="polite">{t("trip.loadError")}</Text>
              <Button label={t("trip.retry")} variant="secondary" onPress={() => void load()} />
            </Card>
          ) : !trip ? null : trip.role === "viewer" ? (
            <Text>{t("trip.viewerNote")}</Text>
          ) : (
            <>
              <View style={{ gap: 12 }} onLayout={(e) => (fieldY.current = e.nativeEvent.layout.y)}>
                <StopsField
                  stops={stops}
                  gaps={gaps}
                  onChange={(next) => {
                    setStops(next);
                    setError(undefined);
                  }}
                  onFocus={() => scroll.current?.scrollTo({ y: fieldY.current - 12 })}
                />
              </View>
              {clock ? (
                <Text color="muted" accessibilityLiveRegion="polite">
                  {t("newTrip.clock", { place: clock.name })}
                </Text>
              ) : null}
              <Text color="muted">{t("tripPlaces.note")}</Text>
              {error ? (
                <Text color="vermilion" accessibilityLiveRegion="polite">
                  {error}
                </Text>
              ) : null}
              <Button
                label={t("tripPlaces.save")}
                variant="dark"
                fullWidth
                loading={busy}
                onPress={() => void save()}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
