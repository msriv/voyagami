import { formatDate } from "@voyagami/locale";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";

import type { components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { localFirst } from "@/local/localFirst";
import { useTheme } from "@/theme";
import { Dashes, Text } from "@/ui";
import { Icon } from "@/ui/icons";

import { kindIcon } from "./kindIcons";
import type { Trip } from "./summary";

type Booking = components["schemas"]["Booking"];

const SHOWN = 3;

/** The next few bookings on the trip page, each as a ticket with a torn edge. */
export function TripBookings({ trip, locale }: { trip: Trip; locale: string }) {
  const { t } = useTranslation();
  const { colors, hitArea } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const [bookings, setBookings] = useState<Booking[] | undefined>();
  const canEdit = trip.role !== "viewer";

  useFocusEffect(
    useCallback(() => {
      let live = true;
      localFirst(
        // The Bookings screen keeps the same thing under this name, so either one fills the other.
        `bookings:${trip.id}`,
        async () => {
          const { bookings } = await api.unwrap(
            api.GET("/v1/trips/{tripId}/bookings", { params: { path: { tripId: trip.id } } }),
          );
          return { trip, bookings };
        },
        (d) => {
          if (live) setBookings(d.bookings);
        },
      ).catch(() => undefined); // the Bookings tile is still there and says what went wrong
      return () => {
        live = false;
      };
    }, [api, trip]),
  );

  if (!bookings || (bookings.length === 0 && !canEdit)) return null;
  // Soonest first, and the ones without a time last.
  const sorted = [...bookings].sort((a, b) => (a.startsAt ?? "9").localeCompare(b.startsAt ?? "9"));
  const now = new Date().toISOString();
  const ahead = sorted.filter((b) => !b.startsAt || (b.endsAt ?? b.startsAt) >= now);
  const shown = (ahead.length > 0 ? ahead : sorted).slice(0, SHOWN);
  const link = (label: string, href: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push(href as never)}
      style={{ minHeight: hitArea.min, justifyContent: "center" }}
    >
      <Text variant="caption" color="link" style={{ fontWeight: "800" }}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <Text variant="title" heading style={{ flexGrow: 1 }}>
          {t("bookings.title")}
        </Text>
        {canEdit ? link(t("bookings.add"), `/trips/${trip.id}/add-booking`) : null}
      </View>
      {bookings.length === 0 ? <Text color="muted">{t("bookings.emptyTrip")}</Text> : null}
      {shown.map((b, i) => {
        const when = b.startsAt
          ? formatDate(new Date(b.startsAt), locale, {
              timeZone: b.startTimeZone ?? trip.timeZone,
            })
          : t("bookings.noTime");
        const route =
          b.from && b.to
            ? t("bookings.route", {
                from: b.from.code ?? b.from.name,
                to: b.to.code ?? b.to.name,
              })
            : undefined;
        const detail = [when, route && route !== b.title ? b.title : b.provider]
          .filter(Boolean)
          .join(" · ");
        return (
          <Pressable
            key={b.id}
            accessibilityRole="button"
            accessibilityLabel={t("bookings.bookingLabel", {
              kind: t(`bookings.kinds.${b.kind}`),
              name: b.title,
              when,
            })}
            onPress={() => router.push(`/trips/${trip.id}/bookings`)}
            style={({ pressed }) => ({
              flexDirection: "row",
              borderRadius: 20,
              overflow: "hidden",
              backgroundColor: colors.surface,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <View
              style={{
                width: 60,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: [colors.gold, colors.matcha][i % 2],
              }}
            >
              <Icon name={kindIcon(b.kind)} color={colors.ink} />
            </View>
            <Dashes vertical color={colors.chipOff} />
            <View style={{ flex: 1, paddingVertical: 12, paddingHorizontal: 14, gap: 2 }}>
              <Text variant="bodyStrong">{route ?? b.title}</Text>
              <Text variant="caption">{detail}</Text>
            </View>
          </Pressable>
        );
      })}
      {bookings.length > shown.length
        ? link(t("bookings.all", { count: bookings.length }), `/trips/${trip.id}/bookings`)
        : null}
    </View>
  );
}
