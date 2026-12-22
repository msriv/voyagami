import { formatDate, formatDistance, formatMoney } from "@voyagami/locale";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback } from "react";
import { Image, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTranslation } from "@/i18n";
import { RecapVideo } from "@/recap/RecapVideo";
import { entryOf, useRecap } from "@/recap/useRecap";
import { useProfile } from "@/profile";
import { PlacePhoto } from "@/photos/PlacePhoto";
import { useCityPhotos } from "@/photos/useCityPhotos";
import { useTheme } from "@/theme";
import { isoToDate } from "@/trips/dates";
import { countryName } from "@/trips/destinations";
import { Button, Card, IconButton, Text, useLargeText } from "@/ui";
import { Icon } from "@/ui/icons";

/** The end-of-trip summary: stamp, numbers, money and a few journal highlights. */
export default function RecapScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const router = useRouter();
  const { locale, units } = useProfile();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, load } = useRecap(id);

  const cityPhoto = useCityPhotos();

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const back = (
    <IconButton
      accessibilityLabel={t("recap.back")}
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
            <Text>{state.kind === "notFound" ? t("recap.notFound") : t("recap.loadError")}</Text>
            {state.kind === "error" ? (
              <Button label={t("recap.retry")} variant="secondary" onPress={() => void load()} />
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const { recap, trip, names, journal } = state;
  const day = (iso: string) => formatDate(isoToDate(iso), locale, { timeZone: "UTC" });
  const { start, end } = trip.dates;
  const range =
    start && end
      ? t("trip.dateRange", {
          start: day(start),
          end: formatDate(isoToDate(end), locale, { timeZone: "UTC", withYear: true }),
        })
      : "";
  const empty = recap.stops === 0 && recap.highlights.length === 0 && recap.spentMinor === 0;
  const money = (n: number) => formatMoney(n, recap.currency, locale);
  const photos = journal.reduce((n, e) => n + e.photos.length, 0);
  const stats = [
    { key: "days", count: recap.days },
    { key: "stops", count: recap.stops },
    ...(photos > 0 ? [{ key: "photos", count: photos } as const] : []),
    { key: "friends", count: recap.crew },
  ] as const;
  const favourite = recap.favouriteDay;
  const favouriteTitle = journal.find((e) => e.date === favourite?.date && e.title)?.title;
  const row = {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    minHeight: 48,
    paddingVertical: 8,
  } as const;
  const line = { borderTopWidth: 1, borderTopColor: colors.line };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.indigo }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          {back}
          <Text variant="title" color="white" style={{ flexShrink: 1 }}>
            {t("recap.title")}
          </Text>
        </View>

        <View style={{ marginHorizontal: -20 }}>
          <PlacePhoto
            photo={cityPhoto(trip.destinations ?? [])}
            height={210}
            fallback="train"
            ground={colors.indigo}
          />
        </View>
        <RecapStamp
          place={[...new Set((trip.destinations ?? []).map((d) => countryName(d.countryCode)))]
            .slice(0, 2)
            .join(" + ")}
          dates={range}
        />
        <View accessible style={{ alignItems: "center", gap: 4 }}>
          <Text variant="display" color="white" heading style={{ textAlign: "center" }}>
            {trip.title}
          </Text>
          {range ? (
            <Text color="white" style={{ textAlign: "center" }}>
              {range}
            </Text>
          ) : null}
        </View>

        {empty ? (
          <Card>
            <Text>{t("recap.empty")}</Text>
          </Card>
        ) : (
          <>
            <View
              accessible
              accessibilityLabel={`${t("recap.stats")}: ${stats
                .map(({ key, count }) => t(`recap.${key}`, { count }))
                .join(", ")}`}
              style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
            >
              {stats.map(({ key, count }) => (
                <View
                  key={key}
                  style={{
                    flexGrow: 1,
                    flexBasis: 74,
                    padding: 12,
                    borderRadius: 18,
                    backgroundColor: "rgba(255,255,255,0.14)",
                  }}
                >
                  <Text variant="display" color="white" style={{ fontSize: 26, lineHeight: 30 }}>
                    {count}
                  </Text>
                  <Text variant="caption" color="white">
                    {t(`recap.words.${key}`, { count })}
                  </Text>
                </View>
              ))}
            </View>
            {recap.distanceMeters > 0 ? (
              <Text color="white" style={{ textAlign: "center" }}>
                {t("recap.distance", {
                  distance: formatDistance(recap.distanceMeters, units.distance, locale),
                })}
              </Text>
            ) : null}

            <View
              style={{
                borderRadius: radius.card,
                backgroundColor: colors.surface,
                paddingHorizontal: 18,
                paddingVertical: 6,
              }}
            >
              <View style={row}>
                <Text variant="bodyStrong" style={{ flexShrink: 1 }}>
                  {t("recap.spent", { amount: money(recap.spentMinor) })}
                </Text>
                {recap.remainingMinor != null ? (
                  <View
                    style={{
                      flexShrink: 1,
                      paddingHorizontal: 12,
                      paddingVertical: 4,
                      borderRadius: 14,
                      backgroundColor: recap.remainingMinor >= 0 ? colors.matcha : colors.gold,
                    }}
                  >
                    <Text variant="bodyStrong" style={{ fontSize: 14, lineHeight: 20 }}>
                      {t(recap.remainingMinor >= 0 ? "recap.underBudget" : "recap.overBudget", {
                        amount: money(Math.abs(recap.remainingMinor)),
                      })}
                    </Text>
                  </View>
                ) : null}
              </View>
              {recap.settledUp != null ? (
                <View style={[row, line]}>
                  <Text style={{ flexShrink: 1 }}>
                    {t(recap.settledUp ? "recap.settled" : "recap.notSettled")}
                  </Text>
                  {recap.settledUp ? <Icon name="check" color={colors.ink} /> : null}
                </View>
              ) : null}
              {favourite ? (
                <View style={[row, line]}>
                  <Text style={{ flexShrink: 1 }}>{t("recap.favouriteDay")}</Text>
                  <Text variant="bodyStrong" style={{ flexShrink: 1 }}>
                    {[day(favourite.date), favouriteTitle].filter(Boolean).join(" · ")}
                  </Text>
                </View>
              ) : null}
            </View>
          </>
        )}

        <Button
          label={t("recap.play")}
          icon="play"
          variant="accent"
          fullWidth
          onPress={() => router.push(`/trips/${id}/recap-player`)}
        />

        {recap.highlights.length > 0 ? (
          <View style={{ gap: 10 }}>
            <Text variant="title" color="white" heading>
              {t("recap.highlights")}
            </Text>
            {recap.highlights.map((h) => {
              const entry = entryOf(journal, h);
              const photo = entry?.photos[0]?.url;
              return (
                <View
                  key={`${h.date}-${h.authorUid}`}
                  style={{
                    borderRadius: radius.card,
                    backgroundColor: colors.surface,
                    overflow: "hidden",
                  }}
                >
                  {photo ? (
                    <Image
                      source={{ uri: photo }}
                      accessibilityIgnoresInvertColors
                      style={{ width: "100%", height: 170, backgroundColor: colors.matcha }}
                    />
                  ) : null}
                  <View style={{ padding: 16, gap: 4 }}>
                    <Text variant="caption">
                      {day(h.date)}
                      {` · ${names[h.authorUid] || t("members.former")}`}
                    </Text>
                    {entry?.title ? <Text variant="title">{entry.title}</Text> : null}
                    <Text>{h.text}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        <RecapVideo tripId={id} canEdit={trip.role !== "viewer"} />
        <Button
          label={t("recap.planNext")}
          icon="plus"
          variant="secondary"
          fullWidth
          onPress={() => router.push("/trips/new")}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

/** The big round postmark over the photo. Decoration: the page says the same in words below it. */
function RecapStamp({ place, dates }: { place: string; dates: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  // At large text the words would not fit in the ring.
  const large = useLargeText();
  if (!place || large) return null;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        alignSelf: "center",
        marginTop: -110,
        width: 176,
        height: 176,
        borderRadius: 88,
        borderWidth: 5,
        borderColor: colors.vermilion,
        backgroundColor: colors.indigo,
        alignItems: "center",
        justifyContent: "center",
        padding: 10,
        transform: [{ rotate: "-12deg" }],
      }}
    >
      <Text
        variant="bodyStrong"
        color="goldBright"
        style={{ fontSize: 12, lineHeight: 16, letterSpacing: 2 }}
      >
        {t("recap.stamped").toUpperCase()}
      </Text>
      <Text
        variant="display"
        color="white"
        numberOfLines={2}
        style={{
          fontSize: place.length > 9 ? 21 : 34,
          lineHeight: place.length > 9 ? 25 : 38,
          textAlign: "center",
        }}
      >
        {place}
      </Text>
      <Text variant="bodyStrong" color="white" style={{ fontSize: 10, lineHeight: 14 }}>
        {dates}
      </Text>
    </View>
  );
}
