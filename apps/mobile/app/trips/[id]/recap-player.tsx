import { formatDate, formatDistance, formatMoney } from "@voyagami/locale";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTranslation } from "@/i18n";
import { PhotoCredit } from "@/photos/PlacePhoto";
import { useCityPhotos } from "@/photos/useCityPhotos";
import { useProfile } from "@/profile";
import { entryOf, useRecap } from "@/recap/useRecap";
import { useTheme } from "@/theme";
import { isoToDate } from "@/trips/dates";
import { recapCards, type RecapCard } from "@/trips/recapCards";
import {
  Button,
  IconButton,
  Scene,
  type SceneName,
  Text,
  useLargeText,
  useReducedMotion,
} from "@/ui";
import { Icon } from "@/ui/icons";

/** How long each card stays up when nobody is holding or pausing. */
const CARD_MS = 5000;

/**
 * The recap as a story: cards that move on by themselves, a tap to go forward or back, a hold to
 * pause. With reduce motion on, nothing moves on its own. Visible buttons do the same jobs for
 * people who can't tap and hold.
 */
export default function RecapPlayerScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const large = useLargeText();
  const { locale, units } = useProfile();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, load } = useRecap(id);
  const cityPhoto = useCityPhotos();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    void load();
  }, [load]);

  const cards = state.kind === "ready" ? recapCards(state.recap) : [];
  const last = cards.length - 1;
  const playing = !reduceMotion && !paused && !held && index < last;

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setIndex((i) => Math.min(i + 1, last)), CARD_MS);
    return () => clearTimeout(timer);
  }, [playing, index, last]);

  const go = useCallback(
    (delta: number) => setIndex((i) => Math.max(0, Math.min(i + delta, last))),
    [last],
  );

  const close = (
    <IconButton
      accessibilityLabel={t("recapPlayer.close")}
      variant="secondary"
      onPress={() => router.back()}
    >
      <Icon name="close" color={colors.ink} />
    </IconButton>
  );

  if (state.kind !== "ready") {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi, padding: 20, gap: 16 }}>
        <View style={{ flexDirection: "row" }}>{close}</View>
        {state.kind === "loading" ? null : (
          <Text>{state.kind === "notFound" ? t("recap.notFound") : t("recap.loadError")}</Text>
        )}
      </SafeAreaView>
    );
  }

  const { recap, trip, names, journal } = state;
  const day = (iso: string) => formatDate(isoToDate(iso), locale, { timeZone: "UTC" });
  const money = (n: number) => formatMoney(n, recap.currency, locale);
  const card: RecapCard = cards[index] ?? { kind: "cover" };

  // What the crew photographed comes first, then the city. Money and the end are drawn.
  const highlight = card.kind === "highlight" ? recap.highlights[card.index] : undefined;
  const entry = highlight ? entryOf(journal, highlight) : undefined;
  const taken = (
    entry?.photos ??
    journal
      .filter((e) => card.kind !== "day" || e.date === recap.favouriteDay?.date)
      .flatMap((e) => e.photos)
  ).map((p) => p.url);
  const city = cityPhoto(trip.destinations ?? []) ?? undefined;
  const drawn: { scene: SceneName; ground: string } | undefined =
    card.kind === "money"
      ? { scene: "coins", ground: colors.gold }
      : card.kind === "closing"
        ? { scene: "balloon", ground: colors.matcha }
        : undefined;
  const picture = drawn
    ? undefined
    : card.kind === "cover"
      ? (city?.url ?? taken[0])
      : (taken[0] ?? city?.url);
  const second = card.kind === "cover" || drawn || large ? undefined : taken[1];
  const ink = picture ? "white" : "ink";
  // Large text needs the whole card: nothing drawn on top, smaller headings, and it scrolls.
  const heading = large ? "title" : "display";

  const words = { padding: 24, gap: 10 };
  const panel = picture ? "rgba(20,22,27,0.68)" : undefined;

  const body = (() => {
    switch (card.kind) {
      case "cover": {
        const { start, end } = trip.dates;
        return (
          <>
            <Text variant="caption" color={ink}>
              {t("recap.stamped")}
            </Text>
            <Text variant={heading} color={ink} heading>
              {trip.title}
            </Text>
            {start && end ? (
              <Text color={ink}>
                {t("trip.dateRange", {
                  start: day(start),
                  end: formatDate(isoToDate(end), locale, { timeZone: "UTC", withYear: true }),
                })}
              </Text>
            ) : null}
          </>
        );
      }
      case "stats":
        return (
          <>
            <Text variant={heading} color={ink} heading>
              {t("recap.days", { count: recap.days })}
            </Text>
            <Text variant="title" color={ink}>
              {t("recap.stops", { count: recap.stops })}
            </Text>
            <Text variant="title" color={ink}>
              {t("recap.friends", { count: recap.crew })}
            </Text>
            {recap.distanceMeters > 0 ? (
              <Text color={ink}>
                {t("recap.distance", {
                  distance: formatDistance(recap.distanceMeters, units.distance, locale),
                })}
              </Text>
            ) : null}
          </>
        );
      case "money":
        return (
          <>
            <Text variant={heading} color={ink} heading>
              {t("recap.spent", { amount: money(recap.spentMinor) })}
            </Text>
            {recap.remainingMinor != null ? (
              <Text variant="title" color={ink}>
                {t(recap.remainingMinor >= 0 ? "recap.underBudget" : "recap.overBudget", {
                  amount: money(Math.abs(recap.remainingMinor)),
                })}
              </Text>
            ) : null}
            {recap.settledUp != null ? (
              <Text color={ink}>{t(recap.settledUp ? "recap.settled" : "recap.notSettled")}</Text>
            ) : null}
          </>
        );
      case "day":
        return (
          <>
            <Text variant="caption" color={ink}>
              {t("recap.favouriteDay")}
            </Text>
            <Text variant={heading} color={ink} heading>
              {recap.favouriteDay ? day(recap.favouriteDay.date) : ""}
            </Text>
          </>
        );
      case "highlight": {
        const h = highlight;
        if (!h) return null;
        return (
          <>
            <Text variant="caption" color={ink}>
              {day(h.date)}
              {` · ${names[h.authorUid] || t("members.former")}`}
            </Text>
            {entry?.title ? (
              <Text variant={heading} color={ink} heading>
                {entry.title}
              </Text>
            ) : null}
            <Text variant="handwriting" color={ink}>
              {h.text}
            </Text>
          </>
        );
      }
      case "closing":
        return (
          <>
            <Text variant={heading} color={ink} heading>
              {t("recapPlayer.thanks")}
            </Text>
            <Button
              label={t("recapPlayer.again")}
              variant="secondary"
              onPress={() => setIndex(0)}
            />
            <Button label={t("recapPlayer.done")} onPress={() => router.back()} />
          </>
        );
    }
  })();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.night }}>
      <View style={{ padding: 20, gap: 12, flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View
            accessible
            accessibilityLabel={t("recapPlayer.position", { n: index + 1, total: cards.length })}
            style={{ flex: 1, flexDirection: "row", gap: 4 }}
          >
            {cards.map((_, i) => (
              <View
                key={i}
                style={{
                  flex: 1,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: i <= index ? colors.white : "rgba(255,255,255,0.3)",
                }}
              />
            ))}
          </View>
          {close}
        </View>

        <View
          style={{
            flex: 1,
            borderRadius: radius.card,
            backgroundColor: drawn?.ground ?? colors.matcha,
            overflow: "hidden",
            justifyContent: picture ? "flex-end" : "center",
          }}
        >
          {picture ? (
            <Image
              key={picture}
              source={{ uri: picture }}
              accessibilityIgnoresInvertColors
              style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]}
            />
          ) : large ? null : (
            <Scene
              name={drawn?.scene ?? "map"}
              height={180}
              ground={drawn?.ground ?? colors.matcha}
            />
          )}
          {second ? (
            <Image
              key={second}
              source={{ uri: second }}
              accessibilityIgnoresInvertColors
              style={{
                position: "absolute",
                top: 24,
                right: 18,
                width: 118,
                height: 118,
                borderWidth: 7,
                borderBottomWidth: 20,
                borderColor: colors.white,
                transform: [{ rotate: "5deg" }],
              }}
            />
          ) : null}
          {large ? (
            <ScrollView style={{ backgroundColor: panel }} contentContainerStyle={words}>
              {body}
            </ScrollView>
          ) : (
            <View style={[words, { backgroundColor: panel }]}>{body}</View>
          )}
          {/* Tap zones sit over the card but stay out of the closing card's buttons, and of text that scrolls. */}
          {card.kind === "closing" || large ? null : (
            <View
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: 0,
                right: 0,
                flexDirection: "row",
              }}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Pressable
                accessibilityRole="none"
                style={{ flex: 1 }}
                onPress={() => go(-1)}
                onPressIn={() => setHeld(true)}
                onPressOut={() => setHeld(false)}
              />
              <Pressable
                accessibilityRole="none"
                style={{ flex: 1 }}
                onPress={() => go(1)}
                onPressIn={() => setHeld(true)}
                onPressOut={() => setHeld(false)}
              />
            </View>
          )}
          {city && picture === city.url ? (
            <View
              pointerEvents="box-none"
              style={{ position: "absolute", top: 0, left: 0, right: 0, height: 60 }}
            >
              <PhotoCredit photo={city} />
            </View>
          ) : null}
        </View>

        <View
          style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
        >
          <IconButton
            accessibilityLabel={t("recapPlayer.previous")}
            variant="secondary"
            disabled={index === 0}
            onPress={() => go(-1)}
          >
            <Icon name="back" color={colors.ink} />
          </IconButton>
          {reduceMotion ? null : (
            <Button
              label={t(paused ? "recapPlayer.resume" : "recapPlayer.pause")}
              variant="secondary"
              onPress={() => setPaused((p) => !p)}
            />
          )}
          <IconButton
            accessibilityLabel={t("recapPlayer.next")}
            variant="secondary"
            disabled={index === last}
            onPress={() => go(1)}
          >
            <Icon name="forward" color={colors.ink} />
          </IconButton>
        </View>
      </View>
    </SafeAreaView>
  );
}
