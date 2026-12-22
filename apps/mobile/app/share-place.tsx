import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTranslation } from "@/i18n";
import { usePlaceSearch } from "@/places/usePlaceSearch";
import { useTheme } from "@/theme";
import { countryName, suggestedDestinations } from "@/trips/destinations";
import { kindIcon } from "@/trips/kindIcons";
import { ListGroup, ListRow, ScreenHeader, SearchField, Text } from "@/ui";

const MAX_PLACE = 80;

/** Search for the location of a travel log. Only its name goes on the post, never the address or pin. */
export default function SharePlaceScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const { found, status } = usePlaceSearch(query);

  const q = query.trim().toLowerCase();
  // Our own search knows places inside a city but not the city itself, so cities come from here.
  const cities = suggestedDestinations
    .filter((d) => d.name.toLowerCase().includes(q))
    .map((d) => ({ name: d.name, area: countryName(d.countryCode), icon: "map" as const }));
  const places = found
    .filter((r) => !cities.some((c) => c.name === r.name))
    .map((r) => ({
      name: r.name,
      // The last part of an address is the city or country, which is enough to say where it is.
      area: r.address?.split(", ").at(-1),
      detail: r.address,
      icon: kindIcon(r.category, "pin"),
    }));

  const choose = (name: string, area?: string) => {
    const full = area && area !== name ? `${name}, ${area}` : name;
    const place = full.length > MAX_PLACE ? name.slice(0, MAX_PLACE) : full;
    router.dismissTo({ pathname: "/share", params: { place } });
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <ScreenHeader
          title={t("sharePlace.title")}
          backLabel={t("sharePlace.back")}
          onBack={() => router.back()}
        />
        <SearchField
          label={t("sharePlace.label")}
          placeholder={t("sharePlace.placeholder")}
          value={query}
          onChangeText={setQuery}
          maxLength={MAX_PLACE}
          autoFocus
        />
        <ListGroup title={t(q ? "sharePlace.results" : "sharePlace.suggested")}>
          {[...cities, ...places].map((r, i) => (
            <ListRow
              key={`${r.name}-${i}`}
              icon={r.icon}
              label={r.name}
              detail={"detail" in r ? r.detail : r.area}
              end={<></>}
              onPress={() => choose(r.name, r.area)}
            />
          ))}
        </ListGroup>
        {status === "loading" ? (
          <ActivityIndicator accessibilityLabel={t("sharePlace.loading")} color={colors.indigo} />
        ) : status === "failed" ? (
          <Text color="muted" accessibilityLiveRegion="polite">
            {t("sharePlace.failed")}
          </Text>
        ) : status === "done" && cities.length + places.length === 0 ? (
          <Text color="muted" accessibilityLiveRegion="polite">
            {t("sharePlace.none")}
          </Text>
        ) : null}
        {q ? (
          <ListGroup>
            <ListRow
              icon="pencil"
              tint={colors.gold}
              label={t("sharePlace.typed", { place: query.trim() })}
              end={<></>}
              onPress={() => choose(query.trim())}
            />
          </ListGroup>
        ) : null}
        {places.length > 0 ? <Text variant="caption">{t("addPlace.search.credit")}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
