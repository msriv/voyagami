import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AskBanner } from "@/ask/AskBanner";
import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { localFirst } from "@/local/localFirst";
import { PhotoCredit, PlacePhoto } from "@/photos/PlacePhoto";
import { useCityPhotos } from "@/photos/useCityPhotos";
import { useDestinationSearch } from "@/places/usePlaceSearch";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { countryName, sameDestination, suggestedDestinations } from "@/trips/destinations";
import type { PickedStop } from "@/trips/StopsField";
import { partitionTrips, todayIso, type Trip } from "@/trips/summary";
import {
  Chip,
  ListGroup,
  ListRow,
  Scene,
  type SceneName,
  SearchField,
  Text,
  useLargeText,
} from "@/ui";

const CARD_PHOTO = 132;
/** Drawn for a city that has no photo yet. */
const LANDSCAPES: SceneName[] = ["bay", "train", "balloon", "road", "camp"];

export default function ExploreScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const router = useRouter();
  const cityPhoto = useCityPhotos();
  const large = useLargeText();
  const { api } = useAuth();
  const { region } = useProfile();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"all" | "home" | "abroad">("all");
  const [trip, setTrip] = useState<Trip | undefined>();
  const { found, status } = useDestinationSearch(query);

  // Ask works on a trip, so its card is here only when there is one to ask about.
  useEffect(() => {
    localFirst(
      "trips",
      async () => (await api.unwrap(api.GET("/v1/trips"))).trips,
      (list) => setTrip(partitionTrips(list, todayIso()).upcoming.find((x) => x.role !== "viewer")),
    ).catch(() => undefined);
  }, [api]);

  const q = query.trim().toLowerCase();
  const places = suggestedDestinations
    .map((d) => ({ ...d, country: countryName(d.countryCode) }))
    .filter((d) => q || scope === "all" || (d.countryCode === region) === (scope === "home"))
    .filter((d) => !q || `${d.name} ${d.country}`.toLowerCase().includes(q));
  const more = q ? found.filter((m) => !places.some((d) => sameDestination(d, m.destination))) : [];
  const hasHome = suggestedDestinations.some((d) => d.countryCode === region);
  const plan = (destination: string) =>
    router.push({ pathname: "/trips/new", params: { destination } });

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: colors.washi }}
      accessibilityLabel={t("tabs.explore")}
    >
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text variant="display" heading>
          {t("explore.title")}
        </Text>
        <SearchField
          label={t("explore.searchLabel")}
          placeholder={t("explore.searchPlaceholder")}
          value={query}
          onChangeText={setQuery}
        />
        {trip && !q ? <AskBanner tripId={trip.id} tripTitle={trip.title} /> : null}
        <View style={{ gap: 2 }}>
          <Text variant="title" heading>
            {t("explore.sectionTitle")}
          </Text>
          <Text variant="caption">{t("explore.sectionBody")}</Text>
        </View>
        {region && hasHome && !q ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {(["all", "home", "abroad"] as const).map((k) => (
              <Chip
                key={k}
                label={t(`explore.scopes.${k}`, { country: countryName(region) })}
                selected={k === scope}
                onPress={() => setScope(k)}
              />
            ))}
          </View>
        ) : null}
        {places.length === 0 && more.length === 0 && status !== "loading" ? (
          <View style={{ gap: 12 }}>
            <Text color="muted">{t("explore.empty")}</Text>
            <View style={{ marginHorizontal: -20 }}>
              <Scene name="map" />
            </View>
          </View>
        ) : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {places.map((d, i) => {
            const photo = cityPhoto([d]);
            return (
              <View
                key={d.name}
                style={{
                  flexGrow: 1,
                  flexBasis: large ? "100%" : "45%",
                  borderRadius: radius.card,
                  overflow: "hidden",
                  backgroundColor: colors.surface,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("explore.plan", { place: d.name })}
                  onPress={() => plan(d.name)}
                  style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.85 : 1 })}
                >
                  <PlacePhoto
                    photo={photo}
                    height={CARD_PHOTO}
                    small
                    credit={false}
                    fallback={LANDSCAPES[i % LANDSCAPES.length] ?? "bay"}
                    ground={colors.surface}
                  />
                  <View style={{ padding: 14, paddingTop: 10 }}>
                    <Text variant="title" style={{ fontSize: 18, lineHeight: 23 }}>
                      {d.name}
                    </Text>
                    <Text variant="caption">{d.country}</Text>
                  </View>
                </Pressable>
                {photo ? (
                  <View
                    pointerEvents="box-none"
                    style={{ position: "absolute", left: 0, right: 0, top: 0, height: CARD_PHOTO }}
                  >
                    <PhotoCredit photo={photo} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
        {more.length > 0 ? (
          <View style={{ gap: 10 }}>
            <Text variant="title" heading>
              {t("explore.more")}
            </Text>
            <ListGroup>
              {more.map((m) => {
                const stop: PickedStop = { ...m.destination, severalTimeZones: m.severalTimeZones };
                return (
                  <ListRow
                    key={`${stop.name}-${stop.countryCode}-${m.area ?? ""}`}
                    icon="pin"
                    label={stop.name}
                    accessibilityLabel={t("explore.plan", { place: stop.name })}
                    detail={m.area ?? countryName(stop.countryCode)}
                    onPress={() => plan(JSON.stringify(stop))}
                  />
                );
              })}
            </ListGroup>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
