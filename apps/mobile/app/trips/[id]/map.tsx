import { formatDate } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";
import MapView, { LocalTile } from "react-native-maps";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { covers, savedMaps } from "@/maps/offline";
import { OfflineMapRow } from "@/maps/OfflineMapRow";
import { PhotoCredits, PhotoStamp } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { isoToDate } from "@/trips/dates";
import { displayTime } from "@/trips/stops";
import { daysWithStops, directionsUrl, mapPins, regionFor } from "@/trips/mapPins";
import { loadPlan } from "@/trips/plan";
import { PlanPins } from "@/trips/PlanMap";
import type { Stop } from "@/trips/stops";
import { Button, Card, Chip, IconButton, ListGroup, ListRow, Text } from "@/ui";
import { Icon } from "@/ui/icons";

/** Every stop with a pin on a map, numbered by day order, with a day filter and a list for screen readers. */
export default function MapScreen() {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [stops, setStops] = useState<Stop[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState<string | undefined>();
  const [picked, setPicked] = useState<string | undefined>();

  /** True when the server could not be asked, so the plan is the phone's copy. */
  const [offline, setOffline] = useState(false);
  const [saved, setSaved] = useState(savedMaps);
  const [useSaved, setUseSaved] = useState(false);

  useEffect(() => {
    let fresh = false;
    loadPlan(api, id, (plan, fromCache) => {
      setStops(plan.stops);
      fresh = !fromCache;
    })
      .then(() => setOffline(!fresh))
      .catch(() => setFailed(true));
  }, [api, id]);

  const days = useMemo(() => daysWithStops(stops ?? []), [stops]);
  const shown = day ? [day] : days;
  const pins = useMemo(() => mapPins(stops ?? [], shown), [stops, shown]);
  const mine = saved.filter((m) => pins.some((p) => covers(m, p)));
  const [first] = offline || useSaved ? mine : [];
  // Two cities do not fit on a saved map, so it opens on the first one with a pin.
  const framed = first ? pins.filter((p) => covers(first, p)) : pins;
  const callout = pins.find((p) => p.id === picked);
  const dayLabel = (iso: string) => formatDate(isoToDate(iso), locale, { timeZone: "UTC" });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 20 }}>
        <IconButton
          accessibilityLabel={t("map.back")}
          variant="secondary"
          onPress={() => router.back()}
        >
          <Icon name="back" color={colors.ink} />
        </IconButton>
        <Text variant="title" heading style={{ flex: 1 }}>
          {t("map.title")}
        </Text>
      </View>

      {failed ? (
        <Card style={{ margin: 20 }}>
          <Text accessibilityLiveRegion="polite">{t("map.error")}</Text>
        </Card>
      ) : !stops ? (
        <Text style={{ padding: 20 }}>{t("map.loading")}</Text>
      ) : days.length === 0 ? (
        <Card style={{ margin: 20 }}>
          <Text>{t("map.empty")}</Text>
        </Card>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingBottom: 12 }}
            style={{ flexGrow: 0 }}
          >
            <Chip label={t("map.allDays")} selected={!day} onPress={() => setDay(undefined)} />
            {days.map((d) => (
              <Chip
                key={d}
                label={dayLabel(d)}
                selected={d === day}
                onPress={() => setDay(d === day ? undefined : d)}
              />
            ))}
          </ScrollView>

          <View
            style={{ height: 280 }}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <MapView
              key={`${shown.join(",")} ${first ? "saved" : ""}`}
              style={{ flex: 1 }}
              userInterfaceStyle={scheme}
              {...(framed.length > 0 ? { initialRegion: regionFor(framed) } : null)}
              {...(first
                ? {
                    // Apple's map has no empty one to draw on.
                    mapType: Platform.OS === "android" ? "none" : "standard",
                    minZoomLevel: first.minZoom,
                    maxZoomLevel: Math.min(...mine.map((m) => m.maxZoom)),
                  }
                : null)}
            >
              {first
                ? mine.map((m) => <LocalTile key={m.cityId} pathTemplate={m.path} tileSize={512} />)
                : null}
              <PlanPins pins={pins} onPick={setPicked} />
            </MapView>
          </View>

          {first ? (
            <Text variant="caption" style={{ paddingHorizontal: 20, paddingTop: 6 }}>
              {[offline ? t("map.offline.noSignal") : "", t("map.offline.credit")]
                .filter(Boolean)
                .join(" ")}
            </Text>
          ) : null}
          {callout ? (
            <Card style={{ marginHorizontal: 20, marginTop: 12, gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                <PhotoStamp photo={callout.photo} icon="pin" size={72} tilt={-3} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong">{`${callout.number}. ${callout.name}`}</Text>
                  {callout.startLocal ? (
                    <Text variant="caption">{displayTime(callout.startLocal, locale)}</Text>
                  ) : null}
                  {callout.note ? <Text>{callout.note}</Text> : null}
                </View>
              </View>
              <Button
                label={t("map.directions")}
                icon="route"
                fullWidth
                onPress={() =>
                  void Linking.openURL(
                    directionsUrl(Platform.OS, callout.lat, callout.lng, callout.name),
                  ).catch(() => undefined)
                }
              />
            </Card>
          ) : null}

          <ScrollView contentContainerStyle={{ padding: 20, gap: 8 }}>
            {pins.length === 0 ? <Text color="muted">{t("map.noPins")}</Text> : null}
            {offline || pins.length === 0 ? null : (
              <OfflineMapRow
                tripId={id}
                saved={mine}
                more={pins.some((p) => !mine.some((m) => covers(m, p)))}
                on={useSaved}
                onSaved={setSaved}
                onUse={setUseSaved}
              />
            )}
            <ListGroup title={t("map.listHeading")}>
              {pins.map((p) => (
                <ListRow
                  key={p.id}
                  label={`${p.number}. ${p.name}`}
                  detail={dayLabel(p.date)}
                  accessibilityLabel={t("map.pinLabel", {
                    n: p.number,
                    name: p.name,
                    day: dayLabel(p.date),
                  })}
                  icon="pin"
                  selected={p.id === picked}
                  onPress={() => setPicked(p.id)}
                />
              ))}
            </ListGroup>
            <PhotoCredits photos={pins.map((p) => ({ name: p.name, photo: p.photo }))} />
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}
