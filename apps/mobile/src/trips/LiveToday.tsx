import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";
import MapView, { Marker } from "react-native-maps";

import type { components } from "@voyagami/api-client";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Avatar, Text, useLargeText } from "@/ui";
import { Icon } from "@/ui/icons";

import { daysBetween } from "./dates";
import { mapPins, regionFor } from "./mapPins";
import { PlanPins } from "./PlanMap";
import { displayTime, stopsOn, type Stop } from "./stops";
import { countdown, type Trip } from "./summary";
import { legBetween } from "./travel";
import { usePlanFields } from "./usePlanFields";

export interface Person {
  uid: string;
  lat: number;
  lng: number;
  name: string;
  avatar: string | undefined;
}

/** The next stop of a day: the first that starts from `clock` on, or with no times, the first of all. */
export function nextStop(day: Stop[], clock: string): Stop | undefined {
  const timed = day.filter((s) => s.startLocal);
  return timed.length > 0 ? timed.find((s) => (s.startLocal ?? "") >= clock) : day[0];
}

const minutesUntil = (at: string, now: string) => {
  const [h = 0, m = 0] = at.split(":").map(Number);
  const [nh = 0, nm = 0] = now.split(":").map(Number);
  return h * 60 + m - (nh * 60 + nm);
};

/** The trip right now: which day it is, what comes next, and who and what is where. */
export function LiveToday({
  trip,
  stops,
  today,
  clock,
  locale,
  people,
  meets,
}: {
  trip: Trip;
  stops: Stop[];
  /** Today and the time now where the trip is, as YYYY-MM-DD and HH:MM. */
  today: string;
  clock: string;
  locale: string;
  people: Person[];
  meets: components["schemas"]["MeetPoint"][];
}) {
  const { t } = useTranslation();
  const { colors, radius, scheme } = useTheme();
  const { lengthText } = usePlanFields();
  const large = useLargeText();
  const router = useRouter();
  const { start, end } = trip.dates;
  const c = countdown(trip, today);
  const on = c.kind === "ongoing";
  // Before the trip this shows how it starts.
  const date = on ? today : start;
  const day = date && (on || c.kind === "in") ? stopsOn(stops, date) : [];
  const next = nextStop(day, on ? clock : "");
  const wait = next?.startLocal ? minutesUntil(next.startLocal, clock) : 0;
  const before = next ? day[day.indexOf(next) - 1] : undefined;
  const leg = before && next ? legBetween(before, next) : undefined;
  const pins = mapPins(day, date ? [date] : []);
  const spots = meets.flatMap((m) =>
    m.place.lat && m.place.lng
      ? [{ id: m.id, name: m.name, lat: m.place.lat, lng: m.place.lng }]
      : [],
  );
  const everything = [...pins, ...people, ...spots];
  const pill = on
    ? t("live.day", {
        n: daysBetween(start as string, today),
        count: daysBetween(start as string, end as string),
      })
    : c.kind === "in"
      ? t("live.soon", { count: c.days })
      : start
        ? t("live.over")
        : undefined;

  return (
    <View
      style={{ borderRadius: radius.card + 4, overflow: "hidden", backgroundColor: colors.night }}
    >
      <View style={{ padding: 18, gap: 12 }}>
        {pill ? (
          <View
            style={{
              alignSelf: "flex-start",
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: radius.pill,
              backgroundColor: on ? colors.vermilion : colors.gold,
            }}
          >
            {on ? (
              <View
                style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.night }}
              />
            ) : null}
            <Text variant="caption" color={on ? "night" : "ink"} style={{ fontWeight: "800" }}>
              {pill}
            </Text>
          </View>
        ) : null}
        <Text variant="display" color="white" heading style={{ fontSize: 28, lineHeight: 32 }}>
          {!on
            ? trip.title
            : !next
              ? t("live.nothing")
              : t(wait > 0 ? "live.nextIn" : "live.next", {
                  name: next.place.name ?? "",
                  time: lengthText(wait),
                })}
        </Text>
        {next ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/trips/${trip.id}/itinerary?date=${next.date}`)}
            style={({ pressed }) => ({
              flexDirection: large ? "column" : "row",
              alignItems: large ? "flex-start" : "center",
              gap: 12,
              padding: 12,
              borderRadius: 20,
              backgroundColor: colors.surface,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            {next.startLocal ? (
              <View
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 14,
                  backgroundColor: colors.indigo,
                }}
              >
                <Text variant="bodyStrong" color="white">
                  {displayTime(next.startLocal, locale)}
                </Text>
              </View>
            ) : null}
            <View style={large ? null : { flex: 1 }}>
              <Text variant="bodyStrong">{next.place.name}</Text>
              {leg && !leg.far && before ? (
                <Text variant="caption">
                  {t("live.fromLast", {
                    way: t(leg.walk ? "itinerary.walk" : "itinerary.ride", {
                      minutes: lengthText(leg.minutes),
                    }),
                    name: before.place.name ?? "",
                  })}
                </Text>
              ) : next.note ? (
                <Text variant="caption">{next.note}</Text>
              ) : null}
            </View>
            <Icon name="forward" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {everything.length > 0 ? (
        <View
          accessible
          accessibilityLabel={t("live.mapLabel", { people: people.length, meets: spots.length })}
          style={{ height: 230, backgroundColor: colors.matcha }}
        >
          <MapView
            style={{ flex: 1 }}
            userInterfaceStyle={scheme}
            toolbarEnabled={false}
            initialRegion={regionFor(everything)}
          >
            <PlanPins pins={pins} />
            {spots.map((m) => (
              <Marker
                key={m.id}
                coordinate={{ latitude: m.lat, longitude: m.lng }}
                title={m.name}
                pinColor={colors.goldBright}
              />
            ))}
            {people.map((p) => (
              <Marker
                key={p.uid}
                coordinate={{ latitude: p.lat, longitude: p.lng }}
                anchor={{ x: 0.5, y: 0.5 }}
                title={p.name}
              >
                <Avatar seed={p.avatar} size={40} ring={colors.night} />
              </Marker>
            ))}
          </MapView>
        </View>
      ) : null}
    </View>
  );
}
