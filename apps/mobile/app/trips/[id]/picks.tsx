import { formatDistance } from "@voyagami/locale";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { usePaywall } from "@/plans/Paywall";
import { useTripPlan } from "@/plans/useTripPlan";
import { PhotoStamp, PlacePhoto } from "@/photos/PlacePhoto";
import type { Photo } from "@/photos/useCityPhotos";
import { opensOn } from "@/places/hours";
import { SaveButton } from "@/places/SaveButton";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { SponsoredCard } from "@/sponsored/SponsoredCard";
import { addCatalogPlace } from "@/trips/addCatalogPlace";
import { SetDates } from "@/trips/SetDates";
import { daysInRange } from "@/trips/dates";
import { useSaves } from "@/trips/useSaves";
import { Button, Card, Chip, IconButton, ScreenHeader, Text } from "@/ui";
import { Icon, type IconName } from "@/ui/icons";

const GROUPS = ["see", "eat", "stay", "do", "shop", "nightlife"] as const;
type Group = (typeof GROUPS)[number];
const GROUP_ICONS: Record<Group, IconName> = {
  see: "camera",
  eat: "food",
  stay: "bed",
  do: "ticket",
  shop: "bag",
  nightlife: "star",
};
/** A walk of about twenty minutes. */
const NEAR_METERS = 1500;
type Style = components["schemas"]["TravelStyle"];
type Reason = "style" | "quality" | "distance" | "popularity";

interface Pick {
  place: {
    id: string;
    name: string;
    lat: number;
    lng: number;
    address?: string;
    group: Group;
    photos: Photo[];
    distanceMeters?: number;
    openingHours?: components["schemas"]["OpeningPeriod"][];
    story?: components["schemas"]["PlaceStory"];
  };
  reasons: Reason[];
}

type State =
  | { kind: "loading" }
  | { kind: "gathering" }
  | { kind: "ready"; items: Pick[]; hasMore: boolean; style: Style | undefined }
  | { kind: "noPosition" }
  | { kind: "error" };

/**
 * Picks for you: places ranked for the crew, each with plain reasons and its photo credit.
 * Free shows the first few; "See more" asks the paywall, and the server decides what is allowed.
 */
export default function PicksScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const paywall = usePaywall();
  const { plan } = useTripPlan(useLocalSearchParams<{ id: string }>().id);
  const { id, date } = useLocalSearchParams<{ id: string; date?: string }>();
  const [group, setGroup] = useState<Group>("eat");
  const [limit, setLimit] = useState<number | undefined>();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [near, setNear] = useState(false);
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<string[]>(date ? [date] : []);
  const { locale, units } = useProfile();
  const { saved, toggle } = useSaves(id);
  const [note, setNote] = useState<string | undefined>();
  /** What was being added when it turned out the trip has no dates. */
  const [waiting, setWaiting] = useState<Pick | undefined>();

  const load = useCallback(async () => {
    setState((s) => (s.kind === "gathering" ? s : { kind: "loading" }));
    try {
      const r = await api.unwrap(
        api.GET("/v1/trips/{tripId}/recommendations", {
          params: {
            path: { tripId: id },
            query: { category: group, ...(limit ? { limit } : null) },
          },
        }),
      );
      setState(
        r.loading
          ? { kind: "gathering" }
          : { kind: "ready", items: r.items, hasMore: r.hasMore, style: r.style },
      );
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "bad_request"
          ? { kind: "noPosition" }
          : { kind: "error" },
      );
    }
  }, [api, id, group, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  // The trip's days, to say which picks open on them. The picks work without.
  useEffect(() => {
    if (date) return;
    api
      .unwrap(api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } }))
      .then(({ dates }) => {
        if (dates?.start && dates.end) setDays(daysInRange(dates.start, dates.end));
      })
      .catch(() => undefined);
  }, [api, id, date]);

  // A new city's first places take a minute to arrive, so look again by itself.
  useEffect(() => {
    if (state.kind !== "gathering") return;
    const timer = setTimeout(() => void load(), 15_000);
    return () => clearTimeout(timer);
  }, [state, load]);

  async function add(p: Pick) {
    setNote(undefined);
    setWaiting(undefined);
    try {
      const ok = await addCatalogPlace(api, id, p.place, date);
      if (!ok) return setWaiting(p);
      setNote(t("picks.added", { name: p.place.name }));
    } catch {
      setNote(t("picks.addError"));
    }
  }

  async function save(p: Pick) {
    const now = await toggle(p.place.id);
    setNote(
      now === undefined
        ? t("picks.saveError")
        : t(now ? "picks.saved" : "picks.unsaved", { name: p.place.name }),
    );
  }

  const items = state.kind === "ready" ? state.items : [];
  const opens = (p: Pick) => opensOn(p.place.openingHours, days) === true;
  const isNear = (p: Pick) => (p.place.distanceMeters ?? Infinity) <= NEAR_METERS;
  const shown = items.filter((p) => (!near || isNear(p)) && (!open || opens(p)));
  // A filter that would keep all or none of them is no help.
  const useful = (test: (p: Pick) => boolean) => items.some(test) && !items.every(test);
  const style = state.kind === "ready" ? state.style : undefined;
  const likes = (style?.interests ?? [])
    .map((k) => t(`onboarding.style.interest.${k}`).toLowerCase())
    .join(", ");

  const seeMore = () => {
    if (plan === "free") paywall.show("topPicks");
    else setLimit(50);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <ScreenHeader
          title={t("picks.title")}
          backLabel={t("picks.back")}
          onBack={() => router.back()}
          scene="market"
        />

        {state.kind === "ready" ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push("/onboarding/style?edit=1")}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text>
              {t(likes ? "picks.basedOn" : "picks.noStyle", { style: likes })}{" "}
              <Text variant="bodyStrong" color="indigo">
                {t(likes ? "picks.changeStyle" : "picks.setStyle")}
              </Text>
            </Text>
          </Pressable>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -20 }}
          contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
        >
          {GROUPS.map((g) => (
            <Chip
              key={g}
              label={t(`picks.groups.${g}`)}
              selected={g === group}
              onPress={() => {
                setGroup(g);
                setNear(false);
                setOpen(false);
              }}
            />
          ))}
        </ScrollView>
        {useful(isNear) || useful(opens) ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {useful(isNear) ? (
              <Chip label={t("picks.near")} selected={near} onPress={() => setNear(!near)} />
            ) : null}
            {useful(opens) ? (
              <Chip
                label={t(days.length === 1 ? "picks.openThatDay" : "picks.openOnDays")}
                selected={open}
                onPress={() => setOpen(!open)}
              />
            ) : null}
          </View>
        ) : null}

        <SponsoredCard tripId={id} group={group} />
        {note ? <Text accessibilityLiveRegion="polite">{note}</Text> : null}
        {waiting ? (
          <SetDates tripId={id} note={t("picks.noDay")} onReturn={() => void add(waiting)} />
        ) : null}
        {state.kind === "loading" ? <Text color="muted">{t("picks.loading")}</Text> : null}
        {state.kind === "noPosition" ? (
          <Text accessibilityLiveRegion="polite">{t("picks.noPosition")}</Text>
        ) : null}
        {state.kind === "gathering" ? (
          <Text accessibilityLiveRegion="polite">{t("picks.gathering")}</Text>
        ) : null}
        {state.kind === "error" ? (
          <Card>
            <Text accessibilityLiveRegion="polite">{t("picks.loadError")}</Text>
            <Button label={t("picks.retry")} variant="secondary" onPress={() => void load()} />
          </Card>
        ) : null}
        {state.kind === "ready" && shown.length === 0 ? <Text>{t("picks.empty")}</Text> : null}
        {state.kind === "ready"
          ? shown.map((p) => {
              const photo = p.place.photos[0];
              return (
                <View
                  key={p.place.id}
                  style={{
                    borderRadius: radius.card,
                    overflow: "hidden",
                    backgroundColor: colors.white,
                  }}
                >
                  {photo ? <PlacePhoto photo={photo} height={170} fallback="market" /> : null}
                  <View
                    style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 16 }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t("picks.details", { name: p.place.name })}
                      onPress={() =>
                        router.push(
                          `/trips/${id}/place?placeId=${p.place.id}&reasons=${p.reasons.join(",")}${date ? `&date=${date}` : ""}`,
                        )
                      }
                      style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 14 }}
                    >
                      {photo ? null : (
                        <PhotoStamp
                          photo={null}
                          icon={GROUP_ICONS[p.place.group]}
                          size={68}
                          tilt={-3}
                        />
                      )}
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text variant="bodyStrong" heading>
                          {p.place.name}
                        </Text>
                        {p.place.address ? <Text variant="caption">{p.place.address}</Text> : null}
                        {p.place.story ? <Text>{p.place.story.hook}</Text> : null}
                        {p.reasons.map((r) => (
                          <Text key={r} variant="caption" color="indigo">
                            {r === "distance" && p.place.distanceMeters !== undefined
                              ? t("picks.distance", {
                                  distance: formatDistance(
                                    p.place.distanceMeters,
                                    units.distance,
                                    locale,
                                  ),
                                })
                              : t(`picks.reasons.${r}`)}
                          </Text>
                        ))}
                      </View>
                    </Pressable>
                    <SaveButton
                      name={p.place.name}
                      saved={saved(p.place.id)}
                      onPress={() => void save(p)}
                    />
                    <IconButton
                      accessibilityLabel={t("picks.add", { name: p.place.name })}
                      variant="accent"
                      onPress={() => void add(p)}
                    >
                      <Icon name="plus" color={colors.ink} />
                    </IconButton>
                  </View>
                </View>
              );
            })
          : null}
        {state.kind === "ready" && state.hasMore ? (
          <Button label={t("picks.seeMore")} variant="ghost" fullWidth onPress={seeMore} />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
