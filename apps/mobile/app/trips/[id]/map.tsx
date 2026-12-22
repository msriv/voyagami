import { formatDate } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";
import MapView from "react-native-maps";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { PhotoCredits, PhotoStamp } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { isoToDate } from "@/trips/dates";
import { displayTime } from "@/trips/stops";
import { daysWithStops, directionsUrl, mapPins, regionFor } from "@/trips/mapPins";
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

  useEffect(() => {
    api
      .unwrap(api.GET("/v1/trips/{tripId}/stops", { params: { path: { tripId: id } } }))
      .then((r) => setStops(r.stops))
      .catch(() => setFailed(true));
  }, [api, id]);

  const days = useMemo(() => daysWithStops(stops ?? []), [stops]);
  const shown = day ? [day] : days;
  const pins = useMemo(() => mapPins(stops ?? [], shown), [stops, shown]);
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
              key={shown.join(",")}
              style={{ flex: 1 }}
              userInterfaceStyle={scheme}
              {...(pins.length > 0 ? { initialRegion: regionFor(pins) } : null)}
            >
              <PlanPins pins={pins} onPick={setPicked} />
            </MapView>
          </View>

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
