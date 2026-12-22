import { formatDate, formatTime } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { PlacePhoto } from "@/photos/PlacePhoto";
import { daysBetween, isoToDate } from "@/trips/dates";
import { directionsUrl, hasPin } from "@/trips/mapPins";
import { loadPlan } from "@/trips/plan";
import { displayTime, placeInDay, type Stop } from "@/trips/stops";
import { useTripChanges } from "@/trips/useTripChanges";
import type { Trip } from "@/trips/summary";
import {
  Avatar,
  Button,
  IconButton,
  Input,
  ListGroup,
  ListRow,
  ScreenHeader,
  Sheet,
  Text,
} from "@/ui";
import { Icon } from "@/ui/icons";
import { track } from "@/analytics/track";

type Comment = components["schemas"]["Comment"];

type State =
  | { kind: "loading" }
  | {
      kind: "ready";
      trip: Trip;
      comments: Comment[];
      names: Record<string, string>;
      avatars: Record<string, string>;
      me: string;
    }
  | { kind: "notFound" }
  | { kind: "error" };

/** Comments on one stop (`stopId`) or on the whole trip when there is none. */
export default function CommentsScreen() {
  const { t } = useTranslation();
  const { colors, fontFamily, radius, hitArea } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { id, stopId, title } = useLocalSearchParams<{
    id: string;
    stopId?: string;
    title?: string;
  }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const targetType = stopId ? "stop" : "trip";
  const targetId = stopId ?? id;
  const [state, setState] = useState<State>({ kind: "loading" });
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState<Comment | undefined>();
  const [edit, setEdit] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<{ trip: Trip; stops: Stop[] } | undefined>();
  const [added, setAdded] = useState<string | undefined>();

  // The stop's photo, day and time. The comments show without them.
  useEffect(() => {
    if (!stopId) return;
    let live = true;
    loadPlan(api, id, (d) => {
      if (live) setPlan(d);
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, id, stopId]);

  const load = useCallback(async () => {
    try {
      const path = { params: { path: { tripId: id } } };
      const [trip, { comments }, { members }, me] = await Promise.all([
        api.unwrap(api.GET("/v1/trips/{tripId}", path)),
        api.unwrap(
          api.GET("/v1/trips/{tripId}/comments", {
            params: { path: { tripId: id }, query: { targetType, targetId } },
          }),
        ),
        api.unwrap(api.GET("/v1/trips/{tripId}/members", path)),
        api.unwrap(api.GET("/v1/me")),
      ]);
      const names = Object.fromEntries(members.map((m) => [m.uid, m.displayName ?? ""]));
      const avatars = Object.fromEntries(members.map((m) => [m.uid, m.avatarSeed]));
      setState({ kind: "ready", trip, comments, names, avatars, me: me.id });
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "not_found" ? { kind: "notFound" } : { kind: "error" },
      );
    }
  }, [api, id, targetType, targetId]);

  useTripChanges(id, () => void load());

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const back = (
    <IconButton
      accessibilityLabel={t("comments.back")}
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
              {state.kind === "notFound" ? t("comments.notFound") : t("comments.loadError")}
            </Text>
            {state.kind === "error" ? (
              <Button label={t("comments.retry")} variant="secondary" onPress={() => void load()} />
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const { trip, comments, names, avatars, me } = state;
  const fail = (e: unknown) =>
    setError(t(e instanceof NetworkError ? "comments.errors.offline" : "comments.errors.generic"));

  async function send() {
    const body = draft.trim();
    if (!body) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/comments", {
          params: { path: { tripId: id } },
          body: { targetType, targetId, body },
        }),
      );
      track("comment_added", { tripId: id, target: targetType });
      setDraft("");
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function save(c: Comment) {
    const body = edit.trim();
    if (!body) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.PATCH("/v1/trips/{tripId}/comments/{commentId}", {
          params: { path: { tripId: id, commentId: c.id } },
          body: { body },
        }),
      );
      setOpen(undefined);
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: Comment) {
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.DELETE("/v1/trips/{tripId}/comments/{commentId}", {
          params: { path: { tripId: id, commentId: c.id } },
        }),
      );
      setOpen(undefined);
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  /** Puts what someone said on the checklist, so it gets done. */
  async function addTask(c: Comment) {
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/tasks", {
          params: { path: { tripId: id } },
          body: { title: c.body.replace(/\s+/g, " ").slice(0, 120) },
        }),
      );
      setOpen(undefined);
      setAdded(c.id);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  const canEdit = trip.role !== "viewer";
  const stop = plan?.stops.find((s) => s.id === stopId);
  const { start, end } = trip.dates;
  // 0 for a stop on a day outside the trip's dates, or on a trip without any.
  const dayNumber =
    stop && start && end && stop.date >= start && stop.date <= end
      ? daysBetween(start, stop.date)
      : 0;
  const pin = stop && hasPin(stop) ? stop.place : undefined;
  const canDelete = (c: Comment) => c.authorUid === me || trip.role === "owner";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 20, gap: 14 }}
          keyboardShouldPersistTaps="handled"
        >
          <ScreenHeader
            title={t("comments.title")}
            subtitle={title ?? trip.title}
            backLabel={t("comments.back")}
            onBack={() => router.back()}
            {...(stop?.place.photo
              ? {
                  picture: (
                    <PlacePhoto photo={stop.place.photo} height={170} ground={colors.washi} />
                  ),
                }
              : { scene: "chat" as const })}
          />

          {stop ? (
            <View style={{ gap: 8 }}>
              <Text variant="caption" style={{ fontWeight: "800", letterSpacing: 1 }}>
                {t(dayNumber > 0 ? "comments.stopLine" : "comments.stopLineDate", {
                  day: dayNumber,
                  date: formatDate(isoToDate(stop.date), locale, { timeZone: "UTC" }),
                  n: placeInDay(plan?.stops ?? [], stop) + 1,
                }).toUpperCase()}
              </Text>
              <Text variant="display" style={{ fontSize: 26, lineHeight: 30 }}>
                {stop.place.name}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {stop.startLocal ? (
                  <View
                    style={{
                      minHeight: hitArea.min,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      paddingHorizontal: 14,
                      borderRadius: radius.pill,
                      backgroundColor: colors.surface,
                    }}
                  >
                    <Icon name="clock" size={16} color={colors.ink} />
                    <Text variant="caption" color="ink" style={{ fontWeight: "800" }}>
                      {displayTime(stop.startLocal, locale)}
                    </Text>
                  </View>
                ) : null}
                {pin ? (
                  <Pressable
                    accessibilityRole="link"
                    onPress={() =>
                      void Linking.openURL(
                        directionsUrl(Platform.OS, pin.lat ?? 0, pin.lng ?? 0, pin.name ?? ""),
                      ).catch(() => undefined)
                    }
                    style={{
                      minHeight: hitArea.min,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      paddingHorizontal: 14,
                      borderRadius: radius.pill,
                      backgroundColor: colors.surface,
                    }}
                  >
                    <Icon name="route" size={16} color={colors.ink} />
                    <Text variant="caption" color="ink" style={{ fontWeight: "800" }}>
                      {t("map.directions")}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}

          <Text variant="caption">{t("comments.onlyCrew")}</Text>
          {comments.length === 0 ? <Text color="muted">{t("comments.empty")}</Text> : null}
          {comments.map((c) => {
            const mine = c.authorUid === me;
            const who = mine ? t("comments.you") : names[c.authorUid] || t("members.former");
            const when = new Date(c.createdAt);
            return (
              <View
                key={c.id}
                style={{
                  flexDirection: mine ? "row-reverse" : "row",
                  alignItems: "flex-end",
                  gap: 8,
                }}
              >
                {mine ? null : <Avatar seed={avatars[c.authorUid]} size={34} />}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("comments.commentLabel", { name: who, body: c.body })}
                  disabled={!canEdit && !canDelete(c)}
                  onPress={() => {
                    setError(undefined);
                    setEdit(c.body);
                    setOpen(c);
                  }}
                  style={{
                    flexShrink: 1,
                    maxWidth: "84%",
                    minHeight: hitArea.min,
                    gap: 2,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    borderRadius: 20,
                    borderBottomLeftRadius: mine ? 20 : 6,
                    borderBottomRightRadius: mine ? 6 : 20,
                    backgroundColor: mine ? colors.matcha : colors.surface,
                  }}
                >
                  <Text variant="caption">
                    {t("comments.byLine", {
                      name: who,
                      date: formatDate(when, locale, { timeZone: trip.timeZone }),
                      time: formatTime(when, locale, { timeZone: trip.timeZone }),
                    })}
                    {c.editedAt ? ` ${t("comments.edited")}` : ""}
                  </Text>
                  <Text>{c.body}</Text>
                  {added === c.id ? (
                    <Text variant="caption" color="success" accessibilityLiveRegion="polite">
                      {t("comments.taskAdded")}
                    </Text>
                  ) : null}
                </Pressable>
              </View>
            );
          })}
          {error && !open ? (
            <Text color="vermilion" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </ScrollView>

        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-end",
            gap: 10,
            paddingHorizontal: 16,
            paddingVertical: 10,
            backgroundColor: colors.surface,
            borderTopWidth: 1,
            borderTopColor: colors.line,
          }}
        >
          <TextInput
            accessibilityLabel={t("comments.write")}
            placeholder={t("comments.write")}
            placeholderTextColor={colors.muted}
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={2000}
            style={{
              flex: 1,
              minHeight: hitArea.min,
              maxHeight: 140,
              paddingHorizontal: 14,
              paddingVertical: 10,
              borderRadius: 20,
              backgroundColor: colors.washi,
              color: colors.ink,
              fontFamily: fontFamily.body,
              fontSize: 16,
            }}
          />
          <IconButton
            accessibilityLabel={t("comments.send")}
            variant="primary"
            disabled={busy}
            onPress={() => void send()}
          >
            <Icon name="send" size={20} color={busy ? colors.muted : colors.white} />
          </IconButton>
        </View>
      </KeyboardAvoidingView>

      <Sheet
        visible={open !== undefined}
        onClose={() => setOpen(undefined)}
        title={t(open?.authorUid === me ? "comments.manage" : "comments.manageOther")}
        closeLabel={t("comments.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <View style={{ gap: 12, paddingBottom: 12 }}>
          {open && open.authorUid === me ? (
            <>
              <Input
                label={t("comments.editLabel")}
                value={edit}
                onChangeText={setEdit}
                multiline
                maxLength={2000}
              />
              <Button
                label={t("comments.save")}
                fullWidth
                loading={busy}
                onPress={() => void save(open)}
              />
            </>
          ) : null}
          {open && (canEdit || canDelete(open)) ? (
            <ListGroup>
              {canEdit ? (
                <ListRow
                  label={t("comments.makeTask")}
                  icon="todo"
                  loading={busy}
                  onPress={() => void addTask(open)}
                />
              ) : null}
              {canDelete(open) ? (
                <ListRow
                  label={t("comments.delete")}
                  icon="trash"
                  tint={colors.gold}
                  loading={busy}
                  onPress={() => void remove(open)}
                />
              ) : null}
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
