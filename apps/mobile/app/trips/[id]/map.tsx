import { formatDate } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Linking,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  useWindowDimensions,
  View,
} from "react-native";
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
import {
  daysWithStops,
  directionsUrl,
  joinPins,
  mapPins,
  type PinGroup,
  regionFor,
  scaleAtZoom,
  scaleOf,
} from "@/trips/mapPins";
import { loadPlan } from "@/trips/plan";
import { PIN, PlanPins } from "@/trips/PlanMap";
import type { Stop } from "@/trips/stops";
import { Button, Card, Chip, IconButton, ListGroup, ListRow, Text, useReducedMotion } from "@/ui";
import { Icon } from "@/ui/icons";

/** Every stop with a pin on a map, numbered by day order and joined where they overlap, with a day filter and a list for screen readers. */
export default function MapScreen() {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { width, height, fontScale } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [stops, setStops] = useState<Stop[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState<string | undefined>();
  const [picked, setPicked] = useState<string | undefined>();
  const list = useRef<ScrollViewInstance>(null);
  /** The picked place's card is at the top of the list, so the list goes back up to show it. */
  const pick = (stopId: string) => {
    setPicked(stopId);
    list.current?.scrollTo({ y: 0, animated: !reduceMotion });
  };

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

  const map = useRef<MapView>(null);
  // A small phone keeps room for the list under it.
  const size = { width, height: Math.min(280, height * 0.4) };
  const view = `${shown.join(",")} ${first ? "saved" : ""}`;
  const start = framed.length > 0 ? regionFor(framed) : undefined;
  const maxZoom = first ? Math.min(...mine.map((m) => m.maxZoom)) : 20;
  /** The scale the map was moved to, for the view it was moved in. */
  const [moved, setMoved] = useState<{ view: string; scale: number } | undefined>();
  const scale = moved?.view === view ? moved.scale : start ? scaleOf(start, size) : 0;
  // A joined pin is wider than one that stands alone, and both grow with the text.
  const gap = 1.25 * Math.max(PIN, 18 * fontScale + 4);
  const groups = useMemo(() => joinPins(pins, scale, gap), [pins, scale, gap]);
  /** Zooms in on a joined pin. Places too close to ever come apart are shown one by one instead. */
  const open = (group: PinGroup) => {
    const target = regionFor(group.pins, 0.002);
    const closest = Math.min(scaleOf(target, size), scaleAtZoom(maxZoom));
    if (joinPins(group.pins, closest, gap).length > 1) {
      map.current?.animateToRegion(target, reduceMotion ? 0 : 500);
      return;
    }
    const next = group.pins.findIndex((p) => p.id === picked) + 1;
    pick((group.pins[next % group.pins.length] as PinGroup["pins"][number]).id);
  };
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
            // A ScrollView may shrink by default, and a long list below would cut the chips.
            style={{ flexGrow: 0, flexShrink: 0 }}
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
            style={{ height: size.height }}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <MapView
              ref={map}
              key={view}
              style={{ flex: 1 }}
              userInterfaceStyle={scheme}
              {...(start ? { initialRegion: start } : null)}
              onRegionChangeComplete={(r) => setMoved({ view, scale: scaleOf(r, size) })}
              {...(first
                ? {
                    // Apple's map has no empty one to draw on.
                    mapType: Platform.OS === "android" ? "none" : "standard",
                    minZoomLevel: first.minZoom,
                    maxZoomLevel: maxZoom,
                  }
                : null)}
            >
              {first
                ? mine.map((m) => <LocalTile key={m.cityId} pathTemplate={m.path} tileSize={512} />)
                : null}
              <PlanPins pins={pins} onPick={pick} groups={groups} onOpen={open} />
            </MapView>
          </View>

          {first ? (
            <Text variant="caption" style={{ paddingHorizontal: 20, paddingTop: 6 }}>
              {[offline ? t("map.offline.noSignal") : "", t("map.offline.credit")]
                .filter(Boolean)
                .join(" ")}
            </Text>
          ) : null}
          <ScrollView ref={list} contentContainerStyle={{ padding: 20, gap: 8 }}>
            {callout ? (
              <Card style={{ gap: 6 }}>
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
                  onPress={() => pick(p.id)}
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
