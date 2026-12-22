import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { NetworkError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { daysInRange } from "@/trips/dates";
import { kindIcon } from "@/trips/kindIcons";
import type { Trip } from "@/trips/summary";
import { usePlanFields } from "@/trips/usePlanFields";
import { zonedToUtc } from "@/trips/zoned";
import { Button, choiceField, Input, PickerFields, ScreenHeader, Text } from "@/ui";
import { track } from "@/analytics/track";

const kinds = ["flight", "stay", "train", "bus", "activity", "other"] as const;
type Kind = (typeof kinds)[number];

/**
 * Add a booking by hand: what it is, a name, who runs it, and when it starts.
 * shortcut: no end time, places or price, and no file or photo, until the booking detail screen
 * and the file bucket exist.
 */
export default function AddBookingScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { dayField, timeField } = usePlanFields();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [trip, setTrip] = useState<Trip | undefined>();
  const [kind, setKind] = useState<Kind>("flight");
  const [title, setTitle] = useState("");
  const [provider, setProvider] = useState("");
  const [day, setDay] = useState<string | undefined>();
  const [time, setTime] = useState("");
  const [open, setOpen] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .unwrap(api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } }))
      .then(setTrip)
      .catch(() => setError(t("addBooking.errors.generic")));
  }, [api, id, t]);

  const { start, end } = trip?.dates ?? {};
  const days = start && end ? daysInRange(start, end) : [];

  async function save() {
    if (!trip) return;
    if (!title.trim()) return setError(t("addBooking.errors.title"));
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/bookings", {
          params: { path: { tripId: id } },
          body: {
            kind,
            title: title.trim(),
            ...(provider.trim() ? { provider: provider.trim() } : null),
            ...(day
              ? {
                  startsAt: zonedToUtc(day, time || "00:00", trip.timeZone),
                  startTimeZone: trip.timeZone,
                }
              : null),
          },
        }),
      );
      track("booking_added", { tripId: id, kind });
      router.back();
    } catch (e) {
      setError(
        t(e instanceof NetworkError ? "addBooking.errors.offline" : "addBooking.errors.generic"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader
          title={t("addBooking.title")}
          backLabel={t("addBooking.back")}
          onBack={() => router.back()}
          scene="flight"
        />

        <Input
          label={t("addBooking.titleLabel")}
          placeholder={t("addBooking.titleHint")}
          value={title}
          onChangeText={setTitle}
          maxLength={120}
        />
        <Input
          label={t("addBooking.providerLabel")}
          value={provider}
          onChangeText={setProvider}
          maxLength={120}
        />

        <PickerFields
          open={open}
          onOpen={setOpen}
          fields={[
            choiceField({
              key: "kind",
              label: t("addBooking.kindLabel"),
              icon: kindIcon(kind),
              options: kinds.map((k) => ({ key: k, label: t(`bookings.kinds.${k}`) })),
              value: kind,
              onChange: setKind,
            }),
            ...(days.length > 0
              ? [
                  dayField({
                    days,
                    value: day,
                    onChange: setDay,
                    onClear: () => setDay(undefined),
                  }),
                  timeField({
                    value: time,
                    onChange: (next) => {
                      setTime(next);
                      // A time needs a day to be on.
                      if (next && !day) setDay(days[0]);
                    },
                  }),
                ]
              : []),
          ]}
        />

        {error ? (
          <Text color="vermilion" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
        <Button label={t("addBooking.save")} fullWidth loading={busy} onPress={() => void save()} />
      </ScrollView>
    </SafeAreaView>
  );
}
