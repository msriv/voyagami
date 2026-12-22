import { formatMonth } from "@voyagami/locale";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";

import { useTranslation } from "@/i18n";
import { PlacePhoto } from "@/photos/PlacePhoto";
import type { Photo } from "@/photos/useCityPhotos";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { Text } from "@/ui";

import { isoToDate } from "./dates";
import type { Trip } from "./summary";

/** The trips behind you, as stamps on a page: where, when, and whether it was abroad. */
export function Passport({
  trips,
  locale,
  photo,
}: {
  trips: Trip[];
  locale: string;
  photo: (trip: Trip) => Photo | null | undefined;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { region } = useProfile();
  const router = useRouter();
  const inks = [
    { fill: colors.gold, text: "ink" },
    { fill: colors.matcha, text: "ink" },
    { fill: colors.night, text: "white" },
  ] as const;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <Text variant="title" heading style={{ flexGrow: 1, flexShrink: 1 }}>
          {t("home.passport")}
        </Text>
        <Text variant="caption" color="ink">
          {t("home.passportCount", { count: trips.length })}
        </Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -20 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 10, gap: 14 }}
      >
        {trips.map((trip, i) => {
          const { fill, text } = inks[i % inks.length] ?? inks[0];
          const abroad = trip.destinations.some((d) => region && d.countryCode !== region);
          const kind = region ? t(abroad ? "home.abroad" : "home.domestic") : "";
          const when = trip.dates.start
            ? formatMonth(isoToDate(trip.dates.start), locale, { short: true })
            : "";
          return (
            <Pressable
              key={trip.id}
              accessibilityRole="button"
              accessibilityLabel={[trip.title, when, kind].filter(Boolean).join(", ")}
              onPress={() => router.push(`/trips/${trip.id}`)}
              style={({ pressed }) => ({
                width: 156,
                padding: 12,
                gap: 8,
                borderRadius: 22,
                backgroundColor: fill,
                opacity: pressed ? 0.85 : 1,
                transform: [{ rotate: `${[-2.5, 2, -1.5][i % 3]}deg` }],
              })}
            >
              {kind ? (
                <Text variant="caption" color={text} style={{ fontSize: 11, letterSpacing: 1 }}>
                  {kind.toUpperCase()}
                </Text>
              ) : null}
              <PlacePhoto
                photo={photo(trip)}
                height={72}
                small
                credit={false}
                fallback="road"
                style={{ borderRadius: 12 }}
              />
              <View>
                <Text variant="bodyStrong" color={text}>
                  {trip.title}
                </Text>
                {when ? (
                  <Text variant="caption" color={text}>
                    {when}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
