import { formatTime } from "@voyagami/locale";
import * as Location from "expo-location";
import { getLocales } from "expo-localization";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useConsent } from "@/privacy/Consent";
import { useTheme } from "@/theme";
import type { Trip } from "@/trips/summary";
import { type PlaceResult, usePlaceSearch } from "@/places/usePlaceSearch";
import { kindIcon } from "@/trips/kindIcons";
import { LiveToday } from "@/trips/LiveToday";
import { timeIn, todayIn } from "@/trips/money";
import type { Stop } from "@/trips/stops";
import {
  Avatar,
  Button,
  Card,
  Chip,
  IconButton,
  ListGroup,
  ListRow,
  ScreenHeader,
  SearchField,
  Sheet,
  Text,
  Tiles,
} from "@/ui";
import { Icon } from "@/ui/icons";
import { track } from "@/analytics/track";

type Shared = components["schemas"]["SharedLocation"];
type Meet = components["schemas"]["MeetPoint"];

type State =
  | { kind: "loading" }
  | {
      kind: "ready";
      trip: Trip;
      locations: Shared[];
      stops: Stop[];
      meets: Meet[];
      names: Record<string, string>;
      avatars: Record<string, string>;
      me: string;
    }
  | { kind: "notFound" }
  | { kind: "error" };

/** Who is sharing where, and the control to share your own. Sharing is opt-in and ends by itself. */
export default function LiveScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const { choices } = useConsent();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [proposing, setProposing] = useState(false);
  const [where, setWhere] = useState("");
  const [spot, setSpot] = useState<PlaceResult | undefined>();
  const [late, setLate] = useState(false);
  const [told, setTold] = useState(false);
  const search = usePlaceSearch(proposing && !spot ? where : "");

  const load = useCallback(async () => {
    try {
      const path = { params: { path: { tripId: id } } };
      const [trip, { locations }, { meetPoints }, { members }, me, stops] = await Promise.all([
        api.unwrap(api.GET("/v1/trips/{tripId}", path)),
        api.unwrap(api.GET("/v1/trips/{tripId}/locations", path)),
        api.unwrap(api.GET("/v1/trips/{tripId}/meet-points", path)),
        api.unwrap(api.GET("/v1/trips/{tripId}/members", path)),
        api.unwrap(api.GET("/v1/me")),
        api.unwrap(api.GET("/v1/trips/{tripId}/stops", path)).then(
          (r) => r.stops,
          () => [], // what is next is a bonus here
        ),
      ]);
      const names = Object.fromEntries(members.map((m) => [m.uid, m.displayName ?? ""]));
      const avatars = Object.fromEntries(members.map((m) => [m.uid, m.avatarSeed]));
      setState({
        kind: "ready",
        trip,
        locations,
        stops,
        meets: meetPoints,
        names,
        avatars,
        me: me.id,
      });
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "not_found" ? { kind: "notFound" } : { kind: "error" },
      );
    }
  }, [api, id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const ready = state.kind === "ready" ? state : undefined;
  const mine = ready?.locations.find((l) => l.uid === ready.me);
  const endsAt = mine?.endsAt;

  // While sharing: send a fresh position now and then, and stop when the time is up.
  useEffect(() => {
    if (!endsAt) return;
    let watch: Location.LocationSubscription | undefined;
    let cancelled = false;
    const left = Date.parse(endsAt) - Date.now();
    const timer = setTimeout(() => void load(), Math.max(left, 0) + 1000);
    void Location.watchPositionAsync(
      { accuracy: Location.Accuracy.Balanced, timeInterval: 60_000, distanceInterval: 50 },
      (pos) => {
        void api.PUT("/v1/trips/{tripId}/locations/me", {
          params: { path: { tripId: id } },
          body: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyM: Math.round(pos.coords.accuracy ?? 0),
          },
        });
      },
    ).then((w) => (cancelled ? w.remove() : (watch = w)));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      watch?.remove();
    };
  }, [endsAt, api, id, load]);

  const back = (
    <IconButton
      accessibilityLabel={t("live.back")}
      variant="secondary"
      onPress={() => router.back()}
    >
      <Icon name="back" color={colors.ink} />
    </IconButton>
  );

  if (!ready) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi, padding: 20, gap: 16 }}>
        <View style={{ flexDirection: "row" }}>{back}</View>
        {state.kind === "loading" ? null : (
          <View style={{ gap: 12 }}>
            <Text>{state.kind === "notFound" ? t("live.notFound") : t("live.loadError")}</Text>
            {state.kind === "error" ? (
              <Button label={t("live.retry")} variant="secondary" onPress={() => void load()} />
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const { trip, locations, meets, stops, names, avatars, me } = ready;
  const today = todayIn(trip.timeZone);
  const clock = timeIn(trip.timeZone);
  const canEdit = trip.role !== "viewer";
  const others = locations.filter((l) => l.uid !== me);

  async function start() {
    setBusy(true);
    setError(undefined);
    try {
      if (!choices.location) return setError(t("live.errors.consentOff"));
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) return setError(t("live.errors.denied"));
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      await api.unwrap(
        api.PUT("/v1/trips/{tripId}/locations/me", {
          params: { path: { tripId: id } },
          body: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyM: Math.round(pos.coords.accuracy ?? 0),
            durationMinutes: 60,
          },
        }),
      );
      track("live_location_started", { tripId: id, mode: "live", durationMin: 60 });
      await load();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "live.errors.offline" : "live.errors.generic"));
    } finally {
      setBusy(false);
    }
  }

  async function toggleComing(m: Meet) {
    setError(undefined);
    try {
      const path = { params: { path: { tripId: id, meetPointId: m.id } } };
      await api.unwrap(
        m.iAmComing
          ? api.DELETE("/v1/trips/{tripId}/meet-points/{meetPointId}/confirmation", path)
          : api.PUT("/v1/trips/{tripId}/meet-points/{meetPointId}/confirmation", path),
      );
      await load();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "live.errors.offline" : "live.errors.generic"));
    }
  }

  async function propose() {
    const name = where.trim();
    if (!name) return setError(t("live.errors.where"));
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/meet-points", {
          params: { path: { tripId: id } },
          body: {
            name,
            place: spot
              ? {
                  name,
                  lat: spot.lat,
                  lng: spot.lng,
                  ...(spot.address ? { address: spot.address } : null),
                }
              : { name },
          },
        }),
      );
      track("live_location_started", { tripId: id, mode: "meet_point", durationMin: 0 });
      setProposing(false);
      setWhere("");
      setSpot(undefined);
      await load();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "live.errors.offline" : "live.errors.generic"));
    } finally {
      setBusy(false);
    }
  }

  /** Tells the crew in the trip chat. The person picks how late first. */
  async function sayLate(minutes: number) {
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/comments", {
          params: { path: { tripId: id } },
          body: { targetType: "trip", targetId: id, body: t("live.lateMessage", { minutes }) },
        }),
      );
      setLate(false);
      setTold(true);
    } catch (e) {
      setError(t(e instanceof NetworkError ? "live.errors.offline" : "live.errors.generic"));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.DELETE("/v1/trips/{tripId}/locations/me", { params: { path: { tripId: id } } }),
      );
      await load();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "live.errors.offline" : "live.errors.generic"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <ScreenHeader
          title={t("live.title")}
          subtitle={trip.title}
          backLabel={t("live.back")}
          onBack={() => router.back()}
          scene="map"
        />

        <LiveToday
          trip={trip}
          stops={stops}
          today={today}
          clock={clock}
          locale={locale}
          people={locations.map((l) => ({
            ...l,
            name: l.uid === me ? t("comments.you") : names[l.uid] || t("members.former"),
            avatar: avatars[l.uid],
          }))}
          meets={meets.filter((m) => m.status === "active")}
        />

        <Tiles
          columns={3}
          tiles={[
            {
              key: "late",
              label: t("live.late"),
              icon: "hourglass" as const,
              onPress: () => {
                setError(undefined);
                setTold(false);
                setLate(true);
              },
            },
            ...(canEdit
              ? [
                  {
                    key: "meet",
                    label: t("live.propose"),
                    icon: "flag" as const,
                    onPress: () => {
                      setError(undefined);
                      setProposing(true);
                    },
                  },
                  {
                    key: "expense",
                    label: t("money.add"),
                    icon: "wallet" as const,
                    onPress: () => router.push(`/trips/${id}/add-expense`),
                  },
                ]
              : []),
          ]}
        />
        {told ? <Text accessibilityLiveRegion="polite">{t("live.lateSent")}</Text> : null}

        <Card style={{ gap: 8 }}>
          <Text variant="bodyStrong">{t(mine ? "live.sharingOn" : "live.shareTitle")}</Text>
          <Text color="muted">
            {mine
              ? t("live.until", { time: formatTime(Date.parse(mine.endsAt), locale) })
              : t("live.explain")}
          </Text>
          <Button
            label={t(mine ? "live.stop" : "live.start")}
            variant={mine ? "secondary" : "primary"}
            fullWidth
            loading={busy}
            onPress={() => void (mine ? stop() : start())}
          />
          {error ? (
            <Text color="vermilion" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </Card>

        <Text variant="title" heading>
          {t("live.meetPoints")}
        </Text>
        {meets.length === 0 ? <Text color="muted">{t("live.noMeets")}</Text> : null}
        {meets.map((m) => (
          <Card key={m.id} style={{ gap: 8, alignItems: "flex-start" }}>
            <Text variant="bodyStrong">{m.name}</Text>
            <Text color="muted">
              {m.status === "ended"
                ? t("live.ended")
                : t("live.coming", { count: m.confirmedBy.length })}
            </Text>
            {m.status === "active" ? (
              <Chip
                label={t(m.iAmComing ? "live.imComing" : "live.comingQuestion")}
                selected={m.iAmComing}
                onPress={() => void toggleComing(m)}
              />
            ) : null}
          </Card>
        ))}
        <Text variant="title" heading>
          {t("live.crew")}
        </Text>
        {others.length === 0 ? <Text color="muted">{t("live.nobody")}</Text> : null}
        {others.length > 0 ? (
          <Card style={{ gap: 14 }}>
            {others.map((l) => (
              <View key={l.uid} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Avatar seed={avatars[l.uid]} />
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{names[l.uid] || t("members.former")}</Text>
                  <Text variant="caption">
                    {t("live.updated", { time: formatTime(Date.parse(l.updatedAt), locale) })}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        ) : null}
      </ScrollView>

      <Sheet
        visible={proposing}
        onClose={() => setProposing(false)}
        title={t("live.propose")}
        closeLabel={t("live.cancel")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <View style={{ gap: 12, paddingBottom: 12 }}>
          <SearchField
            label={t("live.whereLabel")}
            placeholder={t("live.whereHint")}
            value={where}
            onChangeText={(text) => {
              setWhere(text);
              setSpot(undefined);
            }}
          />
          {spot ? <Text variant="caption">{spot.address}</Text> : null}
          {search.found.length > 0 ? (
            <ListGroup>
              {search.found.slice(0, 5).map((r) => (
                <ListRow
                  key={`${r.lat},${r.lng},${r.name}`}
                  label={r.name}
                  detail={r.address}
                  icon={kindIcon(r.category, "pin")}
                  onPress={() => {
                    setWhere(r.name);
                    setSpot(r);
                  }}
                />
              ))}
            </ListGroup>
          ) : null}
          {error ? (
            <Text color="vermilion" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <Button
            label={t("live.proposeSave")}
            fullWidth
            loading={busy}
            onPress={() => void propose()}
          />
        </View>
      </Sheet>

      <Sheet
        visible={late}
        onClose={() => setLate(false)}
        title={t("live.late")}
        closeLabel={t("live.cancel")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <View style={{ gap: 12, paddingBottom: 12 }}>
          <Text>{t("live.lateHint")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {[10, 20, 30, 60].map((minutes) => (
              <Chip
                key={minutes}
                label={t("live.lateBy", { minutes })}
                selected={false}
                disabled={busy}
                onPress={() => void sayLate(minutes)}
              />
            ))}
          </View>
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
