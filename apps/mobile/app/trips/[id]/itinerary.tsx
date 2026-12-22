import { formatDate, formatDistance, formatMonth, formatTemperature } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Fragment, useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { PhotoCredits, PhotoStamp } from "@/photos/PlacePhoto";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { useTripChanges } from "@/trips/useTripChanges";
import { isoToDate, shownDays } from "@/trips/dates";
import { dismissAdded } from "@/trips/added";
import { AddedNote } from "@/trips/AddedNote";
import { BestOrder } from "@/trips/BestOrder";
import { countryStarts, tripCountries } from "@/trips/countries";
import { DayTile } from "@/trips/DayTile";
import { DayMap, PLAN_OVERLAP } from "@/trips/DayMap";
import { EditStop } from "@/trips/EditStop";
import { DraggableStop } from "@/trips/DraggableStop";
import { countryName } from "@/trips/destinations";
import { FarApart } from "@/trips/FarApart";
import { kindIcon } from "@/trips/kindIcons";
import { loadPlan } from "@/trips/plan";
import { StopNumber } from "@/trips/PlanMap";
import { SetDates } from "@/trips/SetDates";
import {
  applyOrder,
  displayTime,
  moveBody,
  placeInDay,
  stopsOn,
  type Stop,
  withSaved,
} from "@/trips/stops";
import type { Trip } from "@/trips/summary";
import { dayTravel, legBetween } from "@/trips/travel";
import { usePlanFields } from "@/trips/usePlanFields";
import { useUsualTemperature } from "@/trips/useUsualTemperature";
import {
  Button,
  Card,
  Fab,
  FAB_SPACE,
  IconButton,
  RouteLine,
  Sheet,
  Text,
  useLargeText,
} from "@/ui";
import { Icon } from "@/ui/icons";
import { track } from "@/analytics/track";

type State =
  | { kind: "loading" }
  | { kind: "ready"; trip: Trip; stops: Stop[] }
  | { kind: "notFound" }
  | { kind: "error" };

export default function ItineraryScreen() {
  const { t } = useTranslation();
  const { colors, radius, hitArea } = useTheme();
  const large = useLargeText();
  const { lengthText } = usePlanFields();
  const { units } = useProfile();
  const { api } = useAuth();
  const router = useRouter();
  const { id, date } = useLocalSearchParams<{ id: string; date?: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [day, setDay] = useState<string | undefined>(date);
  const [notes, setNotes] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<Stop | undefined>();
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(async () => {
    try {
      await loadPlan(api, id, (d) => setState({ kind: "ready", ...d }));
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "not_found" ? { kind: "notFound" } : { kind: "error" },
      );
    }
  }, [api, id]);

  // How many comments each stop has. The plan works without it.
  const loadNotes = useCallback(() => {
    api
      .unwrap(api.GET("/v1/trips/{tripId}/comments", { params: { path: { tripId: id } } }))
      .then(({ comments }) => {
        const counts: Record<string, number> = {};
        for (const c of comments) counts[c.targetId] = (counts[c.targetId] ?? 0) + 1;
        setNotes(counts);
      })
      .catch(() => undefined);
  }, [api, id]);

  // Also reloads on coming back from adding a place or a comment.
  useTripChanges(id, () => void load());

  useFocusEffect(
    useCallback(() => {
      void load();
      loadNotes();
    }, [load, loadNotes]),
  );

  const { start, end } = state.kind === "ready" ? state.trip.dates : {};
  const allStops = state.kind === "ready" ? state.stops : undefined;
  const { days, outside, all } = useMemo(
    () =>
      shownDays(
        { ...(start && end ? { start, end } : null) },
        (allStops ?? []).map((s) => s.date),
      ),
    [start, end, allStops],
  );
  const current = day && all.includes(day) ? day : (days[0] ?? outside[0]);
  const inTrip = current !== undefined && days.includes(current);
  const todays = useMemo(
    () => (allStops && current ? stopsOn(allStops, current) : []),
    [allStops, current],
  );
  const usual = useUsualTemperature(todays);

  const back = (
    <IconButton
      accessibilityLabel={t("itinerary.back")}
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
            <Text>
              {state.kind === "notFound" ? t("itinerary.notFound") : t("itinerary.loadError")}
            </Text>
            {state.kind === "error" ? (
              <Button
                label={t("itinerary.retry")}
                variant="secondary"
                onPress={() => void load()}
              />
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const { trip, stops } = state;
  const canEdit = trip.role !== "viewer";
  const travel = dayTravel(todays);
  // With one country there is nothing to tell apart.
  const starts = tripCountries(trip.destinations, stops).length > 1 ? countryStarts(stops) : {};
  function fail(e: unknown) {
    setError(
      t(e instanceof NetworkError ? "itinerary.errors.offline" : "itinerary.errors.generic"),
    );
  }

  /** Moves a stop and shows it at once; puts the list back if the server says no. */
  async function move(stop: Stop, index: number) {
    const body = moveBody(stops, stop, stop.date, index);
    if (!body) return;
    const ids = stopsOn(stops, stop.date).map((s) => s.id);
    ids.splice(placeInDay(stops, stop), 1);
    ids.splice(Math.max(0, index), 0, stop.id);
    setError(undefined);
    setState({ kind: "ready", trip, stops: applyOrder(stops, stop.date, ids) });
    try {
      const saved = await api.unwrap(
        api.PATCH("/v1/trips/{tripId}/stops/{stopId}", {
          params: { path: { tripId: id, stopId: stop.id } },
          body,
        }),
      );
      track("itinerary_reordered", { tripId: id });
      setState((s) => (s.kind === "ready" ? { ...s, stops: withSaved(s.stops, saved) } : s));
    } catch (e) {
      setState({ kind: "ready", trip, stops });
      fail(e);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView>
        <DayMap
          stops={stops}
          date={current}
          onBack={() => router.back()}
          onOpen={() => router.push(`/trips/${id}/map`)}
        />
        <View
          style={{
            marginTop: -PLAN_OVERLAP,
            borderTopLeftRadius: radius.sheetTop,
            borderTopRightRadius: radius.sheetTop,
            backgroundColor: colors.washi,
            padding: 20,
            paddingBottom: FAB_SPACE,
            gap: 16,
          }}
        >
          <Text variant="caption">{trip.title}</Text>

          {days.length === 0 ? (
            <SetDates
              tripId={id}
              note={t(all.length > 0 ? "itinerary.noDatesKept" : "itinerary.noDates")}
              canEdit={canEdit}
            />
          ) : null}
          {all.length === 0 ? null : (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                accessibilityLabel={t("itinerary.daysLabel")}
                contentContainerStyle={{ gap: 8 }}
              >
                {all.map((d) => (
                  <DayTile
                    key={d}
                    date={d}
                    n={days.includes(d) ? days.indexOf(d) + 1 : undefined}
                    locale={locale}
                    selected={d === current}
                    starts={starts[d]?.map(countryName)}
                    onPress={() => setDay(d)}
                  />
                ))}
              </ScrollView>

              {current ? (
                <View style={{ gap: 2 }}>
                  <Text variant="title" heading style={{ fontSize: 24, lineHeight: 30 }}>
                    {inTrip
                      ? t("itinerary.dayTab", {
                          n: days.indexOf(current) + 1,
                          date: formatDate(isoToDate(current), locale, { timeZone: "UTC" }),
                        })
                      : formatDate(isoToDate(current), locale, { timeZone: "UTC" })}
                  </Text>
                  {!inTrip && days.length > 0 ? (
                    <Text variant="caption" color="vermilion">
                      {[t("itinerary.outside"), canEdit ? t("itinerary.outsideHint") : ""]
                        .filter(Boolean)
                        .join(". ")}
                    </Text>
                  ) : null}
                  {todays.length > 0 ? (
                    <Text variant="caption">
                      {[
                        t("itinerary.stops", { count: todays.length }),
                        travel
                          ? t("itinerary.about", {
                              distance: formatDistance(travel.meters, units.distance, locale),
                            })
                          : "",
                        travel?.mostlyWalking ? t("itinerary.mostlyWalking") : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                  ) : null}
                  <FarApart
                    trip={trip}
                    date={current}
                    n={inTrip ? days.indexOf(current) + 1 : undefined}
                    stops={todays}
                  />
                  {usual !== undefined ? (
                    <View
                      style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}
                    >
                      <Icon name="sun" size={18} color={colors.ink} />
                      <Text variant="caption" color="ink" style={{ flexShrink: 1 }}>
                        {t("itinerary.usually", {
                          temperature: formatTemperature(usual, units.temperature, locale),
                          month: formatMonth(isoToDate(current), locale, { year: false }),
                        })}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              {canEdit && current ? (
                <BestOrder
                  tripId={id}
                  date={current}
                  stops={stops}
                  onStops={(next) => setState({ kind: "ready", trip, stops: next })}
                />
              ) : null}

              {todays.length === 0 ? (
                <Text color="muted">
                  {t(canEdit ? "itinerary.emptyDay" : "itinerary.emptyDayViewer")}
                </Text>
              ) : null}
              <View>
                {todays.map((s, i) => {
                  const placeName = s.place.name ?? "";
                  const when = s.startLocal ? displayTime(s.startLocal, locale) : "";
                  const before = todays[i - 1];
                  const leg = before ? legBetween(before, s) : undefined;
                  const count = notes[s.id] ?? 0;
                  return (
                    <Fragment key={s.id}>
                      {i > 0 ? (
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 8,
                            paddingLeft: 34,
                          }}
                        >
                          <RouteLine />
                          {leg ? (
                            <Text variant="caption" style={{ flex: 1 }}>
                              {leg.far
                                ? t("itinerary.apart", {
                                    distance: formatDistance(leg.meters, units.distance, locale),
                                  })
                                : t(leg.walk ? "itinerary.walk" : "itinerary.ride", {
                                    minutes: lengthText(leg.minutes),
                                  })}
                            </Text>
                          ) : null}
                        </View>
                      ) : null}
                      <DraggableStop
                        enabled={canEdit}
                        label={t("itinerary.dragHandle", { name: placeName })}
                        onDrop={(rows) => void move(s, placeInDay(stops, s) + rows)}
                      >
                        <Card
                          style={{
                            flexDirection: large ? "column" : "row",
                            alignItems: large ? "flex-end" : "center",
                            gap: 6,
                            padding: 10,
                          }}
                        >
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={
                              canEdit
                                ? t("itinerary.editStop", { name: placeName })
                                : when
                                  ? t("itinerary.stopLabel", { name: placeName, time: when })
                                  : t("itinerary.stopLabelNoTime", { name: placeName })
                            }
                            disabled={!canEdit}
                            onPress={() => setEditing(s)}
                            style={{
                              ...(large ? { alignSelf: "stretch" } : { flex: 1 }),
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 14,
                              minHeight: hitArea.min,
                            }}
                          >
                            <View>
                              <PhotoStamp
                                photo={s.place.photo}
                                icon={kindIcon(s.place.category, "pin")}
                                tint={i % 2 ? colors.gold : colors.matcha}
                                size={76}
                                tilt={i % 2 ? 3 : -3}
                              />
                              <View style={{ position: "absolute", top: -6, left: -6 }}>
                                <StopNumber n={i + 1} />
                              </View>
                            </View>
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text variant="bodyStrong">{placeName}</Text>
                              {when || s.durationMin ? (
                                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                                  {when ? (
                                    <Text
                                      variant="caption"
                                      color="ink"
                                      style={{ fontWeight: "800" }}
                                    >
                                      {when}
                                    </Text>
                                  ) : null}
                                  {s.durationMin ? (
                                    <Text variant="caption">{lengthText(s.durationMin)}</Text>
                                  ) : null}
                                </View>
                              ) : null}
                              {s.note ? <Text color="muted">{s.note}</Text> : null}
                            </View>
                          </Pressable>
                          <IconButton
                            accessibilityLabel={
                              count > 0
                                ? t("itinerary.commentsCount", { name: placeName, count })
                                : t("itinerary.comments", { name: placeName })
                            }
                            onPress={() =>
                              router.push({
                                pathname: "/trips/[id]/comments",
                                params: { id, stopId: s.id, title: placeName },
                              })
                            }
                          >
                            <Icon name="chat" size={20} color={colors.link} />
                            {count > 0 ? (
                              <View
                                style={{
                                  position: "absolute",
                                  top: -2,
                                  right: -2,
                                  minWidth: 18,
                                  paddingHorizontal: 5,
                                  borderRadius: 9,
                                  backgroundColor: colors.gold,
                                  alignItems: "center",
                                }}
                              >
                                <Text variant="caption" color="ink" style={{ fontSize: 11 }}>
                                  {count}
                                </Text>
                              </View>
                            ) : null}
                          </IconButton>
                        </Card>
                      </DraggableStop>
                    </Fragment>
                  );
                })}
              </View>
              {error ? (
                <Text color="vermilion" accessibilityLiveRegion="polite">
                  {error}
                </Text>
              ) : null}
              <PhotoCredits
                photos={todays.map((s) => ({ name: s.place.name ?? "", photo: s.place.photo }))}
              />
              {usual !== undefined ? (
                <Text variant="caption" style={{ textAlign: "center" }}>
                  {t("itinerary.climateCredit")}
                </Text>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
      {canEdit && inTrip ? (
        <Fab
          label={t("itinerary.add")}
          onPress={() => router.push(`/trips/${id}/add-place?date=${current}`)}
        />
      ) : null}
      <AddedNote tripId={id} onUndone={() => void load()} lift={canEdit && inTrip ? 74 : 0} />

      <Sheet
        visible={editing !== undefined}
        onClose={() => setEditing(undefined)}
        title={editing?.place.name ?? ""}
        closeLabel={t("itinerary.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        {editing ? (
          <EditStop
            key={editing.id}
            tripId={id}
            stop={editing}
            stops={stops}
            days={days.length > 0 ? days : outside}
            numbered={days.length > 0}
            onSaved={(saved) => {
              dismissAdded(); // undoing the adding would lose what was just saved
              setState({ kind: "ready", trip, stops: withSaved(stops, saved) });
              // Follow it, so a stop that moved to another day does not seem to vanish.
              setDay(saved.date);
              setEditing(undefined);
            }}
            onRemoved={() => {
              dismissAdded();
              setState({ kind: "ready", trip, stops: stops.filter((s) => s.id !== editing.id) });
              setEditing(undefined);
            }}
          />
        ) : null}
      </Sheet>
    </SafeAreaView>
  );
}
