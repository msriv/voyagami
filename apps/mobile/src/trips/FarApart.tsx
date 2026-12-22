import { useEffect, useState } from "react";
import { View } from "react-native";

import type { components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { localFirst } from "@/local/localFirst";
import { useTheme } from "@/theme";
import { Text } from "@/ui";
import { Icon } from "@/ui/icons";

import { countryName } from "./destinations";
import type { Stop } from "./stops";
import type { Trip } from "./summary";
import { farApart } from "./travel";
import { utcToZoned } from "./zoned";

type Booking = components["schemas"]["Booking"];

/** Whether a flight, train or bus is booked that leaves or lands on the day, by the clocks there. */
function travelsOn(bookings: Booking[], date: string, zone: string): boolean {
  const on = (at: string | undefined, tz: string | undefined) =>
    at !== undefined && utcToZoned(at, tz ?? zone).date === date;
  return bookings.some(
    (b) =>
      ["flight", "train", "bus"].includes(b.kind) &&
      (on(b.startsAt, b.startTimeZone) || on(b.endsAt, b.endTimeZone ?? b.startTimeZone)),
  );
}

/**
 * A quiet line on a day that holds places a flight apart. It only informs: such a day can be meant,
 * and a day with a flight or train booked says nothing.
 */
export function FarApart({
  trip,
  date,
  n,
  stops,
}: {
  trip: Trip;
  date: string;
  /** The day's number in the trip. Left out for a day outside its dates. */
  n?: number | undefined;
  /** The day's stops in plan order. */
  stops: Stop[];
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  // Undefined until known, so the line never shows and then goes away.
  const [bookings, setBookings] = useState<Booking[] | undefined>();
  const pair = farApart(stops);
  const asks = pair !== undefined;

  useEffect(() => {
    if (!asks) return;
    let live = true;
    localFirst(
      // The same thing the Bookings screen keeps under this name.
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
    ).catch(() => {
      if (live) setBookings([]);
    });
    return () => {
      live = false;
    };
  }, [api, asks, trip]);

  if (!pair || !bookings || travelsOn(bookings, date, trip.timeZone)) return null;
  const [a, b] = pair;
  const abroad = a.place.countryCode !== b.place.countryCode;
  const nameOf = ({ place }: Stop) => {
    const name = place.name ?? "";
    return abroad && place.countryCode
      ? t("itinerary.placeIn", { name, country: countryName(place.countryCode) })
      : name;
  };
  const both = { from: nameOf(a), to: nameOf(b) };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
      <Icon name="plane" size={18} color={colors.ink} />
      <Text variant="caption" color="ink" style={{ flexShrink: 1 }}>
        {n ? t("itinerary.farApart", { n, ...both }) : t("itinerary.farApartOutside", both)}
      </Text>
    </View>
  );
}
