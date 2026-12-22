import { formatDate } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { components } from "@voyagami/api-client";
import { ApiError, NetworkError } from "@voyagami/api-client";

import { AskBanner } from "@/ask/AskBanner";
import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { PlacePhoto } from "@/photos/PlacePhoto";
import { useCityPhotos } from "@/photos/useCityPhotos";
import { useTheme } from "@/theme";
import { useTripChanges } from "@/trips/useTripChanges";
import { AddedNote } from "@/trips/AddedNote";
import { countryStarts, tripCountries } from "@/trips/countries";
import { countryName } from "@/trips/destinations";
import { daysBetween, daysInRange, isoToDate } from "@/trips/dates";
import type { Stop } from "@/trips/stops";
import type { Trip } from "@/trips/summary";
import { DayTile } from "@/trips/DayTile";
import { TripBookings } from "@/trips/TripBookings";
import { TripTabs } from "@/trips/TripTabs";
import { SavedPlaces, useSavedPlaces } from "@/trips/SavedPlaces";
import { TripTasks } from "@/trips/TripTasks";
import { passFor, useTripPlan } from "@/plans/useTripPlan";
import { SyncStatus } from "@/local/SyncStatus";
import {
  Avatar,
  Button,
  Card,
  IconButton,
  Input,
  ListGroup,
  ListRow,
  RiseIn,
  Sheet,
  Text,
  Tiles,
  WavePattern,
} from "@/ui";
import { Icon, type IconName } from "@/ui/icons";

// Itinerary, Money and Journal are in TripTabs.
const SECTIONS = [
  ["map", "map"],
  ["bookings", "ticket"],
  ["crew", "people"],
  ["stays", "bed"],
  ["picks", "star"],
  ["experiences", "compass"],
  ["recap", "film"],
] as const satisfies readonly (readonly [string, IconName])[];

/** How many places or countries the heading names before it counts the rest. */
const NAMED = 4;

/** The city photo at the top of the trip. */
const HERO_HEIGHT = 230;

type State =
  { kind: "loading" } | { kind: "ready"; trip: Trip } | { kind: "notFound" } | { kind: "error" };

/** A line of the trip's heading that opens the screen to change it. */
function EditLine({
  icon,
  text,
  label,
  onPress,
}: {
  icon: IconName;
  text: string;
  label: string;
  onPress: () => void;
}) {
  const { colors, hitArea } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        minHeight: hitArea.min,
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
      }}
    >
      <Icon name={icon} size={18} color={colors.white} />
      <Text
        variant="caption"
        color="white"
        style={{ flexShrink: 1, textDecorationLine: "underline" }}
      >
        {text}
      </Text>
    </Pressable>
  );
}

export default function TripScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const { region } = useProfile();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [stops, setStops] = useState<Stop[]>([]);
  const [crew, setCrew] = useState<components["schemas"]["Member"][]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState(false);
  const [name, setName] = useState("");
  const [formError, setFormError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const { plan, readOnly, pass } = useTripPlan(id);
  const cityPhoto = useCityPhotos();
  const saved = useSavedPlaces(id);

  const load = useCallback(async () => {
    try {
      const trip = await api.unwrap(
        api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } }),
      );
      setState({ kind: "ready", trip });
      setName(trip.title);
      // The avatar stack is decoration: a failure here must not block the trip.
      api
        .unwrap(api.GET("/v1/trips/{tripId}/members", { params: { path: { tripId: id } } }))
        .then((r) => {
          setCrew(r.members);
          setNames(Object.fromEntries(r.members.map((m) => [m.uid, m.displayName ?? ""])));
        })
        .catch(() => undefined);
      // So is what the days add to the countries in the heading.
      api
        .unwrap(api.GET("/v1/trips/{tripId}/stops", { params: { path: { tripId: id } } }))
        .then((r) => setStops(r.stops))
        .catch(() => undefined);
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "not_found" ? { kind: "notFound" } : { kind: "error" },
      );
    }
  }, [api, id]);

  useTripChanges(id, () => void load());

  // Also on coming back from changing the dates.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function change(body: { title?: string; status?: "past" | "planned" }) {
    setBusy(true);
    setFormError(undefined);
    try {
      const trip = await api.unwrap(
        api.PATCH("/v1/trips/{tripId}", { params: { path: { tripId: id } }, body }),
      );
      setState({ kind: "ready", trip });
      setMenu(false);
    } catch (e) {
      setFormError(t(e instanceof NetworkError ? "trip.errors.offline" : "trip.errors.generic"));
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <IconButton
      accessibilityLabel={t("trip.back")}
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
          <Card>
            <Text accessibilityLiveRegion="polite">
              {state.kind === "notFound" ? t("trip.notFound") : t("trip.loadError")}
            </Text>
            {state.kind === "error" ? (
              <Button label={t("trip.retry")} variant="secondary" onPress={() => void load()} />
            ) : null}
          </Card>
        )}
      </SafeAreaView>
    );
  }

  const { trip } = state;
  const { start, end, flexible } = trip.dates;
  const dates =
    start && end
      ? t("trip.dateRange", {
          start: formatDate(isoToDate(start), locale, { timeZone: "UTC" }),
          end: formatDate(isoToDate(end), locale, { timeZone: "UTC", withYear: true }),
        }) +
        ", " +
        t("trip.days", { count: daysBetween(start, end) })
      : t("trip.flexibleDays", { count: flexible?.days ?? 0 });
  const days = start && end ? daysBetween(start, end) : (flexible?.days ?? 0);
  const codes = tripCountries(trip.destinations, stops);
  const starts = codes.length > 1 ? countryStarts(stops) : {};
  const abroad = codes.some((c) => region && c !== region);
  /** The first few names, and how many more there are. One more is named too: it takes no more room. */
  const named = (all: string[], separator: string) =>
    all.length <= NAMED + 1
      ? all.join(separator)
      : t("trip.more", {
          list: all.slice(0, NAMED).join(separator),
          n: all.length - NAMED,
        });
  const kicker = [
    named(codes.map(countryName), " · "),
    ...(abroad ? [t("trip.international")] : []),
  ]
    .filter(Boolean)
    .join(" · ")
    .toUpperCase();
  const buyer = pass ? names[pass.boughtBy] : undefined;
  const archived = trip.status === "past";
  const canEdit = trip.role !== "viewer";
  const photo = cityPhoto(trip.destinations);
  const separator = t("home.listSeparator");
  const allPlaces = trip.destinations.map((d) => d.name);
  const places = named(allPlaces, separator);
  const openDates = () => router.push(`/trips/${id}/dates`);
  const openPlaces = () => router.push(`/trips/${id}/places`);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.indigo }}>
      <ScrollView style={{ backgroundColor: colors.washi }} contentContainerStyle={{ flexGrow: 1 }}>
        <View
          style={{
            backgroundColor: colors.indigo,
            borderBottomLeftRadius: 32,
            borderBottomRightRadius: 32,
            overflow: "hidden",
          }}
        >
          <WavePattern opacity={0.09} />
          <View>
            <PlacePhoto photo={photo} height={HERO_HEIGHT} fallback="bay" ground={colors.indigo} />
            <View
              pointerEvents="box-none"
              style={{
                position: "absolute",
                top: 16,
                left: 16,
                right: 16,
                flexDirection: "row",
                justifyContent: "space-between",
              }}
            >
              <IconButton
                accessibilityLabel={t("trip.back")}
                variant="secondary"
                onPress={() => router.back()}
              >
                <Icon name="back" color={colors.ink} />
              </IconButton>
              <IconButton
                accessibilityLabel={t("trip.menu")}
                variant="secondary"
                onPress={() => setMenu(true)}
              >
                <Icon name="more" color={colors.ink} />
              </IconButton>
            </View>
          </View>
          <View style={{ padding: 20, paddingTop: 6, gap: 12 }}>
            <View style={{ gap: 6 }}>
              {archived ? (
                <Text variant="caption" color="white" style={{ fontWeight: "800" }}>
                  {t("trip.archived").toUpperCase()}
                </Text>
              ) : null}
              {kicker ? (
                <Text
                  variant="caption"
                  color="white"
                  style={{ fontWeight: "800", letterSpacing: 1.5 }}
                >
                  {kicker}
                </Text>
              ) : null}
              <Text
                variant="display"
                color="white"
                heading
                style={{ fontSize: 34, lineHeight: 36 }}
              >
                {trip.title}
              </Text>
              {canEdit ? (
                <EditLine
                  icon="pin"
                  text={places}
                  label={t("tripPlaces.changeLabel", { places: allPlaces.join(separator) })}
                  onPress={openPlaces}
                />
              ) : (
                <Text color="white">{places}</Text>
              )}
              {canEdit ? (
                <EditLine
                  icon="calendar"
                  text={start && end ? dates : [dates, t("tripDates.set")].join(" · ")}
                  label={t("tripDates.changeLabel", { dates })}
                  onPress={openDates}
                />
              ) : (
                <Text variant="caption" color="white">
                  {dates}
                </Text>
              )}
              <SyncStatus onDark onPress={() => router.push(`/trips/${id}/sync`)} />
              {plan === "pass" || plan === "plus" ? (
                <Text variant="caption" color="white">
                  {plan === "pass" && pass
                    ? [
                        buyer ? t("trip.passBoughtBy", { name: buyer }) : t("trip.passActive"),
                        pass.endsOn
                          ? t("trip.passEnds", {
                              date: formatDate(isoToDate(pass.endsOn), locale, {
                                timeZone: "UTC",
                                withYear: true,
                              }),
                            })
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" ")
                    : t(plan === "pass" ? "trip.passActive" : "trip.plusActive")}
                </Text>
              ) : plan === "free" && days > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("trip.passSuggest", {
                    name: t(`plans.tiers.${passFor(days)}`),
                  })}
                  onPress={() => router.push("/plans")}
                  hitSlop={8}
                  style={{ minHeight: 44, justifyContent: "center" }}
                >
                  <Text variant="caption" color="white" style={{ textDecorationLine: "underline" }}>
                    {t("trip.passSuggest", { name: t(`plans.tiers.${passFor(days)}`) })}
                  </Text>
                </Pressable>
              ) : null}
              {readOnly ? (
                <Text variant="caption" color="white" style={{ fontWeight: "800" }}>
                  {t("trip.readOnly")}
                </Text>
              ) : null}
              <Text variant="caption" color="white">
                {t("trip.roleLine", { role: t(`trip.roles.${trip.role}`) })}
              </Text>
            </View>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("trip.crewLabel", {
                  names: crew
                    .map((m) => m.displayName)
                    .filter(Boolean)
                    .join(", "),
                })}
                onPress={() => router.push(`/trips/${trip.id}/crew`)}
                style={{ flexDirection: "row", minHeight: 44, alignItems: "center" }}
              >
                {crew.slice(0, 4).map((m, i) => (
                  <View key={m.uid} style={{ marginLeft: i === 0 ? 0 : -10 }}>
                    <Avatar seed={m.avatarSeed} size={36} ring={colors.indigo} />
                  </View>
                ))}
              </Pressable>
              {trip.role === "owner" ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("trip.invite")}
                  onPress={() => router.push(`/trips/${trip.id}/crew`)}
                  style={{
                    minHeight: 44,
                    paddingHorizontal: 16,
                    borderRadius: 99,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    backgroundColor: colors.surface,
                  }}
                >
                  <Icon name="plus" size={18} color={colors.ink} />
                  <Text variant="bodyStrong">{t("trip.invite")}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>

        <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>
          <TripTabs tripId={trip.id} />
        </View>

        {canEdit && !archived ? (
          <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>
            <AskBanner tripId={trip.id} tripTitle={trip.title} />
          </View>
        ) : null}

        <View style={{ paddingHorizontal: 12, paddingTop: 18 }}>
          <Tiles
            tiles={SECTIONS.map(([key, icon]) => ({
              key,
              icon,
              label: t(`trip.${key}`),
              onPress: () => router.push(`/trips/${trip.id}/${key}` as never),
            }))}
          />
        </View>

        <View style={{ padding: 20, gap: 18 }}>
          {start && end ? (
            <View style={{ gap: 8 }}>
              <Text variant="title" heading>
                {t("trip.dayStrip")}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {daysInRange(start, end).map((iso, i) => (
                  <RiseIn key={iso} delay={Math.min(i, 8) * 40}>
                    <DayTile
                      date={iso}
                      n={i + 1}
                      locale={locale}
                      starts={starts[iso]?.map(countryName)}
                      onPress={() => router.push(`/trips/${trip.id}/itinerary?date=${iso}`)}
                    />
                  </RiseIn>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {canEdit && !archived ? (
            <SavedPlaces
              places={saved}
              onPress={(s) => router.push(`/trips/${trip.id}/add-place?saved=${s.id}`)}
            />
          ) : null}

          <TripBookings trip={trip} locale={locale} />

          {archived ? null : <TripTasks tripId={trip.id} canEdit={canEdit} crew={crew} />}
        </View>
      </ScrollView>
      <AddedNote tripId={trip.id} onUndone={() => void load()} />

      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        title={t("trip.menu")}
        closeLabel={t("trip.menuClose")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        {canEdit ? (
          <View style={{ gap: 12, paddingBottom: 12 }}>
            <Input label={t("trip.nameLabel")} value={name} onChangeText={setName} maxLength={80} />
            <Button
              label={t("trip.save")}
              fullWidth
              loading={busy}
              onPress={() =>
                name.trim()
                  ? void change({ title: name.trim() })
                  : setFormError(t("trip.errors.blankName"))
              }
            />
            <ListGroup>
              <ListRow
                label={t(start && end ? "tripDates.change" : "tripDates.set")}
                detail={dates}
                icon="calendar"
                onPress={() => {
                  setMenu(false);
                  openDates();
                }}
              />
              <ListRow
                label={t("tripPlaces.change")}
                detail={places}
                icon="pin"
                onPress={() => {
                  setMenu(false);
                  openPlaces();
                }}
              />
              {trip.role === "owner" ? (
                <ListRow
                  label={archived ? t("trip.unarchive") : t("trip.archive")}
                  accessibilityLabel={archived ? t("trip.unarchive") : t("trip.archive")}
                  detail={archived ? undefined : t("trip.archiveHint")}
                  icon="book"
                  loading={busy}
                  onPress={() => void change({ status: archived ? "planned" : "past" })}
                />
              ) : null}
            </ListGroup>
            {formError ? (
              <Text color="vermilion" accessibilityLiveRegion="polite">
                {formError}
              </Text>
            ) : null}
          </View>
        ) : (
          <Text>{t("trip.viewerNote")}</Text>
        )}
      </Sheet>
    </SafeAreaView>
  );
}
