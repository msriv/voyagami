import { NetworkError } from "@voyagami/api-client";
import { formatDate } from "@voyagami/locale";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { addDays, daysBetween, isoToDate, planShift } from "@/trips/dates";
import type { Stop } from "@/trips/stops";
import type { Trip } from "@/trips/summary";
import { datesOf, MAX_DAYS, TripDatesField, type When } from "@/trips/TripDatesField";
import { Button, Card, ScreenHeader, Text } from "@/ui";

/** How many stops outside the dates are named one by one. */
const NAMED = 6;

/** Sets or changes when the trip is, and says what that does to the plan before anything is saved. */
export default function TripDatesScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const { locale } = useProfile();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [plan, setPlan] = useState<{ trip: Trip; stops: Stop[] } | undefined>();
  const [failed, setFailed] = useState(false);
  const [when, setWhen] = useState<When>({ mode: "dates", range: {}, days: 7 });
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  // Straight from the server: a copy kept on the phone could hold dates someone changed since.
  const load = useCallback(async () => {
    setFailed(false);
    const params = { path: { tripId: id } };
    try {
      const [trip, { stops }] = await Promise.all([
        api.unwrap(api.GET("/v1/trips/{tripId}", { params })),
        api.unwrap(api.GET("/v1/trips/{tripId}/stops", { params })),
      ]);
      const { start, end, flexible } = trip.dates;
      // Always opens on the calendar: people come here to pick days.
      setWhen({
        mode: "dates",
        range: start && end ? { start, end } : {},
        days: flexible?.days ?? (start && end ? Math.min(daysBetween(start, end), MAX_DAYS) : 7),
      });
      setPlan({ trip, stops });
    } catch {
      setFailed(true);
    }
  }, [api, id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    const dates = datesOf(when);
    if (!dates) return setError(t("newTrip.errors.noDates"));
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.PATCH("/v1/trips/{tripId}", { params: { path: { tripId: id } }, body: { dates } }),
      );
      router.back();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "trip.errors.offline" : "trip.errors.generic"));
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20 }}>
        <ScreenHeader
          title={t("tripDates.title")}
          subtitle={plan?.trip.title}
          backLabel={t("tripDates.back")}
          onBack={() => router.back()}
          scene="road"
        />
        {failed ? (
          <Card>
            <Text accessibilityLiveRegion="polite">{t("trip.loadError")}</Text>
            <Button label={t("trip.retry")} variant="secondary" onPress={() => void load()} />
          </Card>
        ) : !plan ? null : plan.trip.role === "viewer" ? (
          <Text>{t("trip.viewerNote")}</Text>
        ) : (
          <>
            <TripDatesField
              value={when}
              onChange={(next) => {
                setWhen(next);
                setError(undefined);
              }}
              locale={locale}
            />
            <Effect plan={plan} when={when} locale={locale} />
            {error ? (
              <Text color="vermilion" accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}
            <Button
              label={t("tripDates.save")}
              variant="dark"
              fullWidth
              loading={busy}
              onPress={() => void save()}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** What the picked dates do to the stops. Nothing to say when there are none, or nothing changes. */
function Effect({
  plan: { trip, stops },
  when,
  locale,
}: {
  plan: { trip: Trip; stops: Stop[] };
  when: When;
  locale: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const picked = datesOf(when);
  if (!picked || stops.length === 0) return null;
  const day = (iso: string) => formatDate(isoToDate(iso), locale, { timeZone: "UTC" });

  const lines: string[] = [];
  let outside: { id: string; text: string }[] = [];
  if ("flexible" in picked) {
    lines.push(t("tripDates.kept"));
  } else {
    const shift = planShift(
      trip.dates,
      picked,
      stops.map((s) => s.date),
    );
    if (shift !== 0) {
      lines.push(
        t(shift > 0 ? "tripDates.later" : "tripDates.earlier", { count: Math.abs(shift) }),
        t("tripDates.others"),
      );
    }
    outside = stops
      .map((s) => ({ id: s.id, name: s.place.name ?? "", date: addDays(s.date, shift) }))
      .filter((s) => s.date < picked.start || s.date > picked.end)
      .map((s) => ({ id: s.id, text: t("tripDates.stop", { name: s.name, date: day(s.date) }) }));
  }
  if (lines.length === 0 && outside.length === 0) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ backgroundColor: `${colors.gold}40`, borderRadius: 16, padding: 14, gap: 8 }}
    >
      {lines.map((l) => (
        <Text key={l}>{l}</Text>
      ))}
      {outside.length > 0 ? (
        <>
          <Text variant="bodyStrong">{t("tripDates.outside", { count: outside.length })}</Text>
          {outside.slice(0, NAMED).map((s) => (
            <Text key={s.id}>{s.text}</Text>
          ))}
          {outside.length > NAMED ? (
            <Text>{t("tripDates.more", { count: outside.length - NAMED })}</Text>
          ) : null}
          <Text>{t("tripDates.outsideNote")}</Text>
        </>
      ) : null}
    </View>
  );
}
