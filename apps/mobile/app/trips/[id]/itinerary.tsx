import { formatDate } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Fragment, useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { PhotoCredits, PhotoStamp } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { useTripChanges } from "@/trips/useTripChanges";
import { daysInRange, isoToDate } from "@/trips/dates";
import { BestOrder } from "@/trips/BestOrder";
import { DayMap, PLAN_OVERLAP } from "@/trips/DayMap";
import { EditStop } from "@/trips/EditStop";
import { DraggableStop } from "@/trips/DraggableStop";
import { kindIcon } from "@/trips/kindIcons";
import { loadPlan } from "@/trips/plan";
import { StopNumber } from "@/trips/PlanMap";
import { applyOrder, displayTime, moveBody, placeInDay, stopsOn, type Stop } from "@/trips/stops";
import type { Trip } from "@/trips/summary";
import { usePlanFields } from "@/trips/usePlanFields";
import {
  Button,
  Card,
  Chip,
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
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [day, setDay] = useState<string | undefined>();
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

  // Also reloads on coming back from adding a place.
  useTripChanges(id, () => void load());

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const { start, end } = state.kind === "ready" ? state.trip.dates : {};
  const days = useMemo(() => (start && end ? daysInRange(start, end) : []), [start, end]);
  const current = day && days.includes(day) ? day : days[0];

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
  const todays = current ? stopsOn(stops, current) : [];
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
      setState((s) =>
        s.kind === "ready"
          ? { ...s, stops: s.stops.map((x) => (x.id === saved.id ? saved : x)) }
          : s,
      );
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
          <View>
            <Text variant="title" heading>
              {t("itinerary.title")}
            </Text>
            <Text variant="caption">{trip.title}</Text>
          </View>

          {days.length === 0 ? (
            <Text>{t("itinerary.noDates")}</Text>
          ) : (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                accessibilityLabel={t("itinerary.daysLabel")}
                contentContainerStyle={{ gap: 8 }}
              >
                {days.map((d, i) => (
                  <Chip
                    key={d}
                    label={t("itinerary.dayTab", {
                      n: i + 1,
                      date: formatDate(isoToDate(d), locale, { timeZone: "UTC" }),
                    })}
                    selected={d === current}
                    onPress={() => setDay(d)}
                  />
                ))}
              </ScrollView>

              {todays.length === 0 ? (
                <Text color="muted">
                  {t(canEdit ? "itinerary.emptyDay" : "itinerary.emptyDayViewer")}
                </Text>
              ) : null}
              <View>
                {todays.map((s, i) => {
                  const placeName = s.place.name ?? "";
                  const when = s.startLocal ? displayTime(s.startLocal, locale) : "";
                  return (
                    <Fragment key={s.id}>
                      {i > 0 ? (
                        <View style={{ paddingLeft: 34 }}>
                          <RouteLine />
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
                              {when ? <Text variant="caption">{when}</Text> : null}
                              {s.durationMin ? (
                                <Text variant="caption">{lengthText(s.durationMin)}</Text>
                              ) : null}
                              {s.note ? <Text color="muted">{s.note}</Text> : null}
                            </View>
                          </Pressable>
                          <IconButton
                            accessibilityLabel={t("itinerary.comments", { name: placeName })}
                            onPress={() =>
                              router.push({
                                pathname: "/trips/[id]/comments",
                                params: { id, stopId: s.id, title: placeName },
                              })
                            }
                          >
                            <Icon name="chat" size={20} color={colors.indigo} />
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
              {canEdit && current ? (
                <BestOrder
                  tripId={id}
                  date={current}
                  stops={stops}
                  onStops={(next) => setState({ kind: "ready", trip, stops: next })}
                />
              ) : null}
              <PhotoCredits
                photos={todays.map((s) => ({ name: s.place.name ?? "", photo: s.place.photo }))}
              />
            </>
          )}
        </View>
      </ScrollView>
      {canEdit && current ? (
        <Fab
          label={t("itinerary.add")}
          onPress={() => router.push(`/trips/${id}/add-place?date=${current}`)}
        />
      ) : null}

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
            days={days}
            onSaved={(saved) => {
              setState({
                kind: "ready",
                trip,
                stops: stops.map((s) => (s.id === saved.id ? saved : s)),
              });
              // Follow it, so a stop that moved to another day does not seem to vanish.
              setDay(saved.date);
              setEditing(undefined);
            }}
            onRemoved={() => {
              setState({ kind: "ready", trip, stops: stops.filter((s) => s.id !== editing.id) });
              setEditing(undefined);
            }}
          />
        ) : null}
      </Sheet>
    </SafeAreaView>
  );
}
