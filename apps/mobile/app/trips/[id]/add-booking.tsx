import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { NetworkError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { BookingFields, bookingOf, emptyBooking } from "@/bookings/BookingFields";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { daysInRange } from "@/trips/dates";
import type { Trip } from "@/trips/summary";
import { Button, ScreenHeader, Text } from "@/ui";
import { track } from "@/analytics/track";

/**
 * Add a booking by hand: what it is, a name, who runs it, and when it starts.
 * shortcut: no end time, places or price, and the ticket itself is not kept; add them with a booking
 * detail screen.
 */
export default function AddBookingScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [trip, setTrip] = useState<Trip | undefined>();
  const [booking, setBooking] = useState(emptyBooking);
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
    if (!booking.title.trim()) return setError(t("addBooking.errors.title"));
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/bookings", {
          params: { path: { tripId: id } },
          body: bookingOf(booking, trip.timeZone),
        }),
      );
      track("booking_added", { tripId: id, kind: booking.kind });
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

        <BookingFields value={booking} onChange={setBooking} days={days} />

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
