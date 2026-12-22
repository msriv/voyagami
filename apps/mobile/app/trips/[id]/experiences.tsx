import { formatDistance } from "@voyagami/locale";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { PlacePhoto } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { SetDates } from "@/trips/SetDates";
import { usePlanFields } from "@/trips/usePlanFields";
import { Button, Card, IconButton, ListRow, PickerFields, ScreenHeader, Text } from "@/ui";
import { track } from "@/analytics/track";
import { Icon } from "@/ui/icons";

type Experience = components["schemas"]["Experience"];
type Link = Experience["links"][number];
type State =
  | { kind: "loading" }
  | { kind: "gathering" }
  | { kind: "ready"; items: Experience[] }
  | { kind: "off" }
  | { kind: "error" };

/**
 * Things to do near the trip. Partner links leave the app (nothing is booked here); "Add to itinerary"
 * puts the place on the trip's first day at the time the person types.
 */
export default function ExperiencesScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const { api } = useAuth();
  const { locale, units } = useProfile();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [adding, setAdding] = useState<string | undefined>();
  const [time, setTime] = useState("");
  const [field, setField] = useState<string | undefined>();
  const { timeField } = usePlanFields();
  const [note, setNote] = useState<string | undefined>();
  /** What was being added when it turned out the trip has no dates. */
  const [waiting, setWaiting] = useState<Experience | undefined>();

  const load = useCallback(async () => {
    setState((s) => (s.kind === "gathering" ? s : { kind: "loading" }));
    try {
      const { items, loading } = await api.unwrap(
        api.GET("/v1/trips/{tripId}/experiences", { params: { path: { tripId: id } } }),
      );
      setState(loading ? { kind: "gathering" } : { kind: "ready", items });
    } catch (e) {
      // 503 means the list is switched off on the server.
      setState(e instanceof ApiError && e.status === 503 ? { kind: "off" } : { kind: "error" });
    }
  }, [api, id]);

  useEffect(() => {
    void load();
  }, [load]);

  // A new city's first places take a minute to arrive, so look again by itself.
  useEffect(() => {
    if (state.kind !== "gathering") return;
    const timer = setTimeout(() => void load(), 15_000);
    return () => clearTimeout(timer);
  }, [state, load]);

  const open = (link: Link) => {
    // Counting the tap is best effort: it must never stop the person leaving for the partner.
    void api
      .POST("/v1/trips/{tripId}/experiences/clicks", {
        params: { path: { tripId: id } },
        body: { partnerId: link.partnerId },
      })
      .catch(() => undefined);
    void Linking.openURL(link.url);
  };

  async function add(item: Experience) {
    setNote(undefined);
    setWaiting(undefined);
    try {
      const trip = await api.unwrap(
        api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } }),
      );
      const date = trip.dates?.start;
      if (!date) return setWaiting(item);
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/stops", {
          params: { path: { tripId: id } },
          body: {
            date,
            place: { placeId: item.placeId },
            ...(time ? { startLocal: time } : null),
          },
        }),
      );
      track("place_added", { tripId: id, source: "picks", placeGroup: "do" });
      setNote(t("experiences.added", { name: item.name }));
      setAdding(undefined);
      setTime("");
    } catch {
      setNote(t("experiences.addError"));
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader
          title={t("experiences.title")}
          backLabel={t("experiences.back")}
          onBack={() => router.back()}
          scene="market"
        />
        <Text>{t("experiences.note")}</Text>

        {note ? <Text accessibilityLiveRegion="polite">{note}</Text> : null}
        {waiting ? (
          <SetDates
            tripId={id}
            note={t("experiences.noDates")}
            onReturn={() => void add(waiting)}
          />
        ) : null}
        {state.kind === "loading" ? <Text color="muted">{t("experiences.loading")}</Text> : null}
        {state.kind === "off" ? (
          <Text accessibilityLiveRegion="polite">{t("experiences.off")}</Text>
        ) : null}
        {state.kind === "gathering" ? (
          <Text accessibilityLiveRegion="polite">{t("experiences.gathering")}</Text>
        ) : null}
        {state.kind === "error" ? (
          <Card>
            <Text accessibilityLiveRegion="polite">{t("experiences.loadError")}</Text>
            <Button
              label={t("experiences.retry")}
              variant="secondary"
              onPress={() => void load()}
            />
          </Card>
        ) : null}
        {state.kind === "ready" && state.items.length === 0 ? (
          <Text accessibilityLiveRegion="polite">{t("experiences.empty")}</Text>
        ) : null}
        {state.kind === "ready"
          ? state.items.map((item) => (
              <View
                key={item.placeId}
                style={{
                  borderRadius: radius.card,
                  overflow: "hidden",
                  backgroundColor: colors.surface,
                }}
              >
                <PlacePhoto
                  photo={item.photo ?? null}
                  height={170}
                  fallback="market"
                  ground={colors.surface}
                />
                <View style={{ padding: 16, paddingTop: 6, gap: 10 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong" heading>
                        {item.name}
                      </Text>
                      <Text variant="caption">
                        {t("experiences.away", {
                          distance: formatDistance(item.distanceMeters, units.distance, locale),
                        })}
                      </Text>
                    </View>
                    {adding === item.placeId ? null : (
                      <IconButton
                        accessibilityLabel={t("experiences.add", { name: item.name })}
                        variant="accent"
                        onPress={() => {
                          setNote(undefined);
                          setAdding(item.placeId);
                        }}
                      >
                        <Icon name="plus" color={colors.ink} />
                      </IconButton>
                    )}
                  </View>
                  {adding === item.placeId ? (
                    <>
                      <PickerFields
                        open={field}
                        onOpen={setField}
                        fields={[timeField({ value: time, onChange: setTime })]}
                      />
                      <Button
                        label={t("experiences.confirm")}
                        fullWidth
                        onPress={() => void add(item)}
                      />
                    </>
                  ) : null}
                </View>
                {item.links.map((link) => (
                  <ListRow
                    key={link.partnerId}
                    label={t("experiences.openPartner", { name: link.name })}
                    icon="open"
                    tint={colors.gold}
                    onPress={() => open(link)}
                  />
                ))}
              </View>
            ))
          : null}
      </ScrollView>
    </SafeAreaView>
  );
}
