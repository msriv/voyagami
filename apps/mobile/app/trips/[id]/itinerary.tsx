import { formatDate } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Fragment, useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError } from "@voyagami/api-client";

import { localFirst } from "@/local/localFirst";
import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { PhotoCredits, PhotoStamp, PlacePhoto } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { useTripChanges } from "@/trips/useTripChanges";
import { daysInRange, isoToDate } from "@/trips/dates";
import { BestOrder } from "@/trips/BestOrder";
import { DayMap, PLAN_OVERLAP } from "@/trips/DayMap";
import { DraggableStop } from "@/trips/DraggableStop";
import { kindIcon } from "@/trips/kindIcons";
import { StopNumber } from "@/trips/PlanMap";
import { displayTime, isValidTime, planMove, stopsOn, type Move, type Stop } from "@/trips/stops";
import type { Trip } from "@/trips/summary";
import {
  Button,
  Card,
  Chip,
  Fab,
  FAB_SPACE,
  IconButton,
  Input,
  ListGroup,
  ListRow,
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
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [day, setDay] = useState<string | undefined>();
  const [editing, setEditing] = useState<Stop | undefined>();
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      await localFirst(
        `stops:${id}`,
        async () => {
          const [trip, { stops }] = await Promise.all([
            api.unwrap(api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } })),
            api.unwrap(api.GET("/v1/trips/{tripId}/stops", { params: { path: { tripId: id } } })),
          ]);
          return { trip, stops };
        },
        (d) => setState({ kind: "ready", ...d }),
      );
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
  // The stop being edited, as it is now: a move changes its day and place in the list.
  const live = editing ? (stops.find((s) => s.id === editing.id) ?? editing) : undefined;

  function open(next: Stop) {
    setError(undefined);
    setEditing(next);
    setTime(next?.startLocal ?? "");
    setDuration(next?.durationMin ? String(next.durationMin) : "");
    setNote(next?.note ?? "");
  }

  function fail(e: unknown) {
    setError(
      t(e instanceof NetworkError ? "itinerary.errors.offline" : "itinerary.errors.generic"),
    );
  }

  async function save() {
    const minutes = duration.trim() === "" ? 0 : Number(duration);
    if (!editing) return;
    if (!isValidTime(time.trim())) return setError(t("itinerary.errors.time"));
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
      return setError(t("itinerary.errors.duration"));
    }
    setBusy(true);
    setError(undefined);
    try {
      const saved = await api.unwrap(
        api.PATCH("/v1/trips/{tripId}/stops/{stopId}", {
          params: { path: { tripId: id, stopId: editing.id } },
          body: { startLocal: time.trim(), durationMin: minutes, note: note.trim() },
        }),
      );
      setState({ kind: "ready", trip, stops: [...stops.filter((s) => s.id !== saved.id), saved] });
      setEditing(undefined);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  /** Moves a stop and shows it at once; puts the list back if the server says no. */
  async function move(stop: Stop, how: Move) {
    const plan = planMove(stops, stop, how);
    if (!plan) return;
    setError(undefined);
    setState({ kind: "ready", trip, stops: plan.local });
    try {
      const saved = await api.unwrap(
        api.PATCH("/v1/trips/{tripId}/stops/{stopId}", {
          params: { path: { tripId: id, stopId: stop.id } },
          body: plan.body,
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

  async function remove(stop: Stop) {
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.DELETE("/v1/trips/{tripId}/stops/{stopId}", {
          params: { path: { tripId: id, stopId: stop.id } },
        }),
      );
      track("place_removed", { tripId: id });
      setState({ kind: "ready", trip, stops: stops.filter((s) => s.id !== stop.id) });
      setEditing(undefined);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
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
                        onDrop={(rows) =>
                          void move(s, {
                            kind: "to",
                            index: todays.findIndex((x) => x.id === s.id) + rows,
                          })
                        }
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
                            onPress={() => open(s)}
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
                                <Text variant="caption">
                                  {t("itinerary.minutes", { count: s.durationMin })}
                                </Text>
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
        title={t("itinerary.editTitle")}
        closeLabel={t("itinerary.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <View style={{ gap: 12, paddingBottom: 12 }}>
          {live?.place.photo ? (
            <PlacePhoto
              photo={live.place.photo}
              height={150}
              style={{ borderRadius: radius.card }}
            />
          ) : null}
          <Input
            label={t("itinerary.timeLabel")}
            value={time}
            onChangeText={setTime}
            maxLength={5}
            keyboardType="numbers-and-punctuation"
          />
          <Input
            label={t("itinerary.durationLabel")}
            value={duration}
            onChangeText={setDuration}
            maxLength={4}
            keyboardType="number-pad"
          />
          <Input
            label={t("itinerary.noteLabel")}
            value={note}
            onChangeText={setNote}
            maxLength={2000}
            multiline
          />
          <Button
            label={t("itinerary.save")}
            fullWidth
            loading={busy}
            onPress={() => void save()}
          />
          {live ? (
            <View style={{ gap: 8 }}>
              <Text variant="bodyStrong">{t("itinerary.moveHeading")}</Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                {(["up", "down"] as const).map((dir) => {
                  const off = !planMove(stops, live, { kind: dir });
                  return (
                    <IconButton
                      key={dir}
                      accessibilityLabel={t(
                        dir === "up" ? "itinerary.moveUp" : "itinerary.moveDown",
                      )}
                      variant="secondary"
                      disabled={off}
                      onPress={() => void move(live, { kind: dir })}
                    >
                      <Icon name={dir} color={off ? colors.muted : colors.ink} />
                    </IconButton>
                  );
                })}
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                accessibilityLabel={t("itinerary.moveToDay")}
                contentContainerStyle={{ gap: 8 }}
              >
                {days.map((d, i) =>
                  d === live.date ? null : (
                    <Chip
                      key={d}
                      label={t("itinerary.moveToDayN", { n: i + 1 })}
                      selected={false}
                      onPress={() => void move(live, { kind: "day", date: d })}
                    />
                  ),
                )}
              </ScrollView>
            </View>
          ) : null}
          {live ? (
            <ListGroup>
              <ListRow
                label={t("itinerary.remove")}
                icon="trash"
                tint={colors.gold}
                loading={busy}
                onPress={() => void remove(live)}
              />
            </ListGroup>
          ) : null}
          {error ? (
            <Text color="vermilion" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </View>
      </Sheet>
    </SafeAreaView>
  );
}
