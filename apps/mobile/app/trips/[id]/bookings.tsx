import { formatDate, formatTime } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError, type components } from "@voyagami/api-client";

import { BookingFiles } from "@/bookings/BookingFiles";
import { FlightStatus } from "@/bookings/FlightStatus";
import { fitsTrip, type WaitingMail } from "@/bookings/mail";
import { localFirst } from "@/local/localFirst";
import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { PhotoStamp } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { kindIcon } from "@/trips/kindIcons";
import { useTripChanges } from "@/trips/useTripChanges";
import type { Trip } from "@/trips/summary";
import {
  Button,
  Card,
  Fab,
  FAB_SPACE,
  IconButton,
  ListGroup,
  ListRow,
  ScreenHeader,
  Sheet,
  Text,
} from "@/ui";
import { Icon } from "@/ui/icons";

type Booking = components["schemas"]["Booking"];

type State =
  | { kind: "loading" }
  | { kind: "ready"; trip: Trip; bookings: Booking[] }
  | { kind: "notFound" }
  | { kind: "error" };

/** Reservations and tickets on a trip, soonest first, then the ones without a time. */
export default function BookingsScreen() {
  const { t } = useTranslation();
  const { colors, hitArea } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [open, setOpen] = useState<Booking | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [mails, setMails] = useState<WaitingMail[]>([]);

  const load = useCallback(async () => {
    try {
      await localFirst(
        `bookings:${id}`,
        async () => {
          const [trip, { bookings }] = await Promise.all([
            api.unwrap(api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } })),
            api.unwrap(
              api.GET("/v1/trips/{tripId}/bookings", { params: { path: { tripId: id } } }),
            ),
          ]);
          return { trip, bookings };
        },
        (d) => setState({ kind: "ready", ...d }),
      );
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "not_found" ? { kind: "notFound" } : { kind: "error" },
      );
    }
  }, [api, id]);

  // Also reloads on coming back from adding a booking.
  useTripChanges(id, () => void load());

  useFocusEffect(
    useCallback(() => {
      void load();
      api
        .unwrap(api.GET("/v1/me/booking-mail"))
        .then((box) => setMails(box.mails))
        .catch(() => undefined);
    }, [load, api]),
  );

  const back = (
    <IconButton
      accessibilityLabel={t("bookings.back")}
      variant="secondary"
      onPress={() => router.back()}
    >
      <Icon name="back" color={colors.ink} />
    </IconButton>
  );

  if (state.kind !== "ready") {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi, padding: 20, gap: 16 }}>
        <View style={{ flexDirection: "row" }}>{back}</View>
        {state.kind === "loading" ? null : (
          <View style={{ gap: 12 }}>
            <Text>
              {state.kind === "notFound" ? t("bookings.notFound") : t("bookings.loadError")}
            </Text>
            {state.kind === "error" ? (
              <Button label={t("bookings.retry")} variant="secondary" onPress={() => void load()} />
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const { trip, bookings } = state;
  const canEdit = trip.role !== "viewer";
  const waiting = mails.filter((m) => m.candidates.length > 0 && fitsTrip(m, trip)).length;
  const sorted = [...bookings].sort((a, b) =>
    a.startsAt && b.startsAt
      ? a.startsAt.localeCompare(b.startsAt)
      : a.startsAt
        ? -1
        : b.startsAt
          ? 1
          : 0,
  );

  function when(b: Booking): string {
    if (!b.startsAt) return t("bookings.noTime");
    const at = new Date(b.startsAt);
    const timeZone = b.startTimeZone ?? trip.timeZone;
    return `${formatDate(at, locale, { timeZone })}, ${formatTime(at, locale, { timeZone })}`;
  }

  async function remove(booking: Booking) {
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.DELETE("/v1/trips/{tripId}/bookings/{bookingId}", {
          params: { path: { tripId: id, bookingId: booking.id } },
        }),
      );
      setState({ kind: "ready", trip, bookings: bookings.filter((b) => b.id !== booking.id) });
      setOpen(undefined);
    } catch (e) {
      setError(
        t(e instanceof NetworkError ? "bookings.errors.offline" : "bookings.errors.generic"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: FAB_SPACE, gap: 16 }}>
        <ScreenHeader
          title={t("bookings.title")}
          subtitle={trip.title}
          backLabel={t("bookings.back")}
          onBack={() => router.back()}
          scene="flight"
        />

        {canEdit && waiting > 0 ? (
          <ListGroup>
            <ListRow
              label={t("bookings.mail", { count: waiting })}
              detail={t("bookings.mailHint")}
              icon="ticket"
              onPress={() => router.push(`/trips/${id}/import-booking`)}
            />
          </ListGroup>
        ) : null}
        {sorted.length === 0 ? (
          <Text color="muted">{t(canEdit ? "bookings.empty" : "bookings.emptyViewer")}</Text>
        ) : null}
        {sorted.map((b, i) => (
          <Card key={b.id}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("bookings.bookingLabel", {
                kind: t(`bookings.kinds.${b.kind}`),
                name: b.title,
                when: when(b),
              })}
              onPress={() => {
                setError(undefined);
                setOpen(b);
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 14,
                minHeight: hitArea.min,
              }}
            >
              <PhotoStamp
                photo={null}
                icon={kindIcon(b.kind)}
                tint={i % 2 ? colors.gold : colors.matcha}
                size={68}
                tilt={i % 2 ? 3 : -3}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="caption">{t(`bookings.kinds.${b.kind}`).toUpperCase()}</Text>
                <Text variant="bodyStrong">{b.title}</Text>
                {b.provider ? <Text color="muted">{b.provider}</Text> : null}
                <Text variant="caption">{when(b)}</Text>
              </View>
            </Pressable>
            {b.kind === "flight" ? <FlightStatus tripId={id} bookingId={b.id} /> : null}
          </Card>
        ))}

        {canEdit ? (
          <ListGroup>
            <ListRow
              label={t("bookings.import")}
              icon="download"
              tint={colors.gold}
              onPress={() => router.push(`/trips/${id}/import-booking`)}
            />
          </ListGroup>
        ) : null}
      </ScrollView>
      {canEdit ? (
        <Fab label={t("bookings.add")} onPress={() => router.push(`/trips/${id}/add-booking`)} />
      ) : null}

      <Sheet
        visible={open !== undefined}
        onClose={() => setOpen(undefined)}
        title={open?.title ?? t("bookings.title")}
        closeLabel={t("bookings.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <View style={{ gap: 12, paddingBottom: 12 }}>
          {open ? (
            <BookingFiles
              key={open.id}
              tripId={id}
              bookingId={open.id}
              canEdit={canEdit}
              onBlocked={() => setOpen(undefined)}
            />
          ) : null}
          {canEdit ? (
            <ListGroup>
              <ListRow
                label={t("bookings.remove")}
                icon="trash"
                tint={colors.gold}
                loading={busy}
                onPress={() => open && void remove(open)}
              />
            </ListGroup>
          ) : null}
          {error ? (
            <Text color="vermilion" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </View>
      </Sheet>
    </SafeAreaView>
  );
}
