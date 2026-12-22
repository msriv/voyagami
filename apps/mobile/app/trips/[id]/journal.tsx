import { formatDate, formatWeekday } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError, type components } from "@voyagami/api-client";

import { localFirst } from "@/local/localFirst";
import { useAuth } from "@/auth";
import { pickPhotos, uploadPhoto } from "@/feed/photos";
import { useTranslation } from "@/i18n";
import { DayStamp } from "@/journal/DayStamp";
import { type JournalPicture, Polaroids } from "@/journal/Polaroids";
import { PhotoCredits, PhotoStamp } from "@/photos/PlacePhoto";
import { useConsent } from "@/privacy/Consent";
import { useTheme } from "@/theme";
import { countryName } from "@/trips/destinations";
import { shownDays, isoToDate } from "@/trips/dates";
import { SetDates } from "@/trips/SetDates";
import { kindIcon } from "@/trips/kindIcons";
import { stopsOn, type Stop } from "@/trips/stops";
import type { Trip } from "@/trips/summary";
import {
  Avatar,
  Button,
  Card,
  Chip,
  IconButton,
  Input,
  MoodFace,
  ScreenHeader,
  Text,
  useLargeText,
} from "@/ui";
import { Icon } from "@/ui/icons";
import { track } from "@/analytics/track";

type Entry = components["schemas"]["JournalEntry"];
type Member = components["schemas"]["Member"];

const MAX_PHOTOS = 6;

const moods = ["happy", "excited", "calm", "grateful", "tired", "meh"] as const;
type Mood = (typeof moods)[number];

type State =
  | { kind: "loading" }
  | { kind: "ready"; trip: Trip; entries: Entry[]; stops: Stop[]; crew: Member[]; me: string }
  | { kind: "notFound" }
  | { kind: "error" };

// A copy kept on the phone before photos came has none.
const picturesOf = (e: Entry | undefined): JournalPicture[] =>
  ((e?.photos ?? []) as Entry["photos"]).map((p) => ({ id: p.id, uri: p.url }));

/** The trip's stop on a day: the only destination, or the one nearest to the day's first place. */
function destinationNear(all: Trip["destinations"], stop: Stop | undefined) {
  if (all.length === 1) return all[0];
  const far = (d: (typeof all)[number]) =>
    stop?.place.lat !== undefined &&
    stop.place.lng !== undefined &&
    d.lat !== undefined &&
    d.lng !== undefined
      ? Math.hypot(d.lat - stop.place.lat, d.lng - stop.place.lng)
      : Infinity;
  const best = [...all].sort((a, b) => far(a) - far(b))[0];
  if (best && far(best) < Infinity) return best;
  // Trips made before destinations had a position: the country is still certain when there is only one.
  const code = all[0]?.countryCode;
  return code && all.every((d) => d.countryCode === code)
    ? { name: countryName(code), countryCode: code }
    : undefined;
}

/** The date and the day's name, with a stamp beside them. */
function DayHead({
  date,
  n,
  count,
  destination,
  locale,
  children,
}: {
  date: string;
  /** 0 for a day outside the trip's dates. */
  n: number;
  count: number;
  destination: { name: string; countryCode: string } | undefined;
  locale: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const large = useLargeText();
  const day = isoToDate(date);
  const short = formatDate(day, locale, { timeZone: "UTC" });
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="caption" style={{ fontWeight: "800", letterSpacing: 1 }}>
          {[
            formatWeekday(day, locale, { timeZone: "UTC" }),
            short,
            n > 0 ? t("journal.dayOf", { n, count }) : t("journal.outside"),
          ]
            .join(" · ")
            .toUpperCase()}
        </Text>
        {children}
      </View>
      {destination && !large ? (
        <DayStamp place={destination.name} code={destination.countryCode} date={short} />
      ) : null}
    </View>
  );
}

/**
 * One day's page: its name, your photos, the plan it is given as children, and your own entry to write.
 * shortcut: no voice notes and no autosave of drafts; add them with the journal's next version.
 */
function DayEntry({
  tripId,
  place,
  date,
  mine,
  plan,
  head,
  children,
  onChange,
}: {
  tripId: string;
  /** Where the trip goes first, to fill in the share screen. */
  place: string;
  date: string;
  mine: Entry | undefined;
  plan: Stop[];
  /** Puts the field for the day's name in the page's heading. */
  head: (title: ReactNode) => ReactNode;
  children: ReactNode;
  onChange: (entry: Entry | undefined) => void;
}) {
  const { t } = useTranslation();
  const { colors, radius, fontFamily, hitArea } = useTheme();
  const { choices } = useConsent();
  const large = useLargeText();
  const { api } = useAuth();
  const router = useRouter();
  const [text, setText] = useState(mine?.text ?? "");
  const [mood, setMood] = useState<Mood | undefined>(mine?.mood as Mood | undefined);
  const [priv, setPriv] = useState(mine?.visibility === "private");
  const [error, setError] = useState<string | undefined>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState(mine?.title ?? "");
  const [pictures, setPictures] = useState(() => picturesOf(mine));
  const [picking, setPicking] = useState(false);

  const fail = (e: unknown) =>
    setError(t(e instanceof NetworkError ? "journal.errors.offline" : "journal.errors.generic"));

  async function addPhotos() {
    if (!choices.photos) return setError(t("share.errors.photosOff"));
    setPicking(true);
    setError(undefined);
    try {
      const picked = await pickPhotos(MAX_PHOTOS - pictures.length);
      if (!picked) setError(t("share.errors.noPicker"));
      else if (picked.length > 0) {
        setSaved(false);
        setPictures([...pictures, ...picked.map((uri) => ({ uri }))]);
      }
    } catch {
      setError(t("share.errors.photo"));
    }
    setPicking(false);
  }

  /** Uploads the photos that are only on the phone. They keep their IDs, so saving again after a failed save does not send them twice. */
  async function stored(): Promise<string[]> {
    const fresh = pictures.filter((p) => !p.id);
    if (fresh.length === 0) return pictures.flatMap((p) => p.id ?? []);
    const { uploads } = await api.unwrap(
      api.POST("/v1/trips/{tripId}/journal/{date}/photos", {
        params: { path: { tripId, date } },
        body: { count: fresh.length },
      }),
    );
    const next = [...pictures];
    for (const [i, u] of uploads.entries()) {
      const p = fresh[i] as JournalPicture;
      await uploadPhoto(p.uri, u.url, u.headers);
      next[next.indexOf(p)] = { ...p, id: u.photoId };
    }
    setPictures(next);
    return next.flatMap((p) => p.id ?? []);
  }

  async function save() {
    if (!text.trim() && pictures.length === 0) return setError(t("journal.errors.empty"));
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      const photoIds = await stored();
      const entry = await api.unwrap(
        api.PUT("/v1/trips/{tripId}/journal/{date}", {
          params: { path: { tripId, date } },
          body: {
            title: title.trim(),
            text: text.trim(),
            photoIds,
            ...(mood ? { mood } : null),
            visibility: priv ? "private" : "crew",
            stopIds: plan.slice(0, 20).map((s) => s.id),
          },
        }),
      );
      track("journal_entry_added", { tripId, photos: photoIds.length });
      onChange(entry);
      setSaved(true);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.DELETE("/v1/trips/{tripId}/journal/{date}", { params: { path: { tripId, date } } }),
      );
      onChange(undefined);
      setText("");
      setTitle("");
      setPictures([]);
      setMood(undefined);
      setPriv(false);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 16 }}>
      {head(
        <TextInput
          accessibilityLabel={t("journal.titleLabel")}
          value={title}
          onChangeText={(v) => {
            setTitle(v);
            setSaved(false);
          }}
          maxLength={80}
          multiline
          submitBehavior="blurAndSubmit"
          placeholder={t("journal.titlePlaceholder")}
          placeholderTextColor={colors.muted}
          style={{
            minHeight: hitArea.min,
            paddingVertical: 0,
            color: colors.ink,
            fontFamily: fontFamily.display,
            fontSize: 30,
            lineHeight: 34,
          }}
        />,
      )}
      <Polaroids
        pictures={pictures}
        onRemove={
          busy
            ? undefined
            : (p) => {
                setSaved(false);
                setPictures(pictures.filter((x) => x !== p));
              }
        }
      />
      {pictures.length < MAX_PHOTOS ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("journal.addPhotos")}
          accessibilityState={{ disabled: busy || picking, busy: picking }}
          disabled={busy || picking}
          onPress={() => void addPhotos()}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            minHeight: 52,
            padding: 12,
            borderRadius: radius.card,
            borderWidth: 2,
            borderStyle: "dashed",
            borderColor: colors.chipOff,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          {picking ? (
            <ActivityIndicator color={colors.ink} />
          ) : (
            <Icon name="camera" size={20} color={colors.ink} />
          )}
          <Text variant="bodyStrong" style={{ flexShrink: 1 }}>
            {t("journal.addPhotos")}
          </Text>
        </Pressable>
      ) : null}
      {children}
      <View style={{ gap: 8 }}>
        <Text variant="bodyStrong">{t("journal.moodLabel")}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 10 }}>
          {moods.map((m) => (
            <Pressable
              key={m}
              accessibilityRole="button"
              accessibilityLabel={t(`journal.moods.${m}`)}
              accessibilityState={{ selected: m === mood }}
              onPress={() => setMood(m === mood ? undefined : m)}
              style={{
                width: `${Math.floor(100 / (large ? 2 : moods.length))}%`,
                alignItems: "center",
                gap: 4,
              }}
            >
              <View
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 23,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: m === mood ? colors.vermilion : colors.surface,
                }}
              >
                <MoodFace mood={m} />
              </View>
              <Text
                variant="caption"
                color={m === mood ? "ink" : "muted"}
                style={{ fontSize: 12, lineHeight: 16 }}
              >
                {t(`journal.moods.${m}`)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 16, gap: 10 }}>
        <Input
          label={t("journal.entryLabel")}
          value={text}
          onChangeText={(v) => {
            setText(v);
            setSaved(false);
          }}
          maxLength={10000}
          multiline
        />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Chip label={t("journal.justMe")} selected={priv} onPress={() => setPriv(!priv)} />
          <Text variant="caption" style={{ flex: 1 }}>
            {t(priv ? "journal.privateHint" : "journal.crewHint")}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Button
          label={t("journal.save")}
          style={{ flex: 1 }}
          loading={busy}
          onPress={() => void save()}
        />
        {mine ? (
          <>
            <IconButton
              accessibilityLabel={t("journal.shareFeed")}
              variant="secondary"
              disabled={busy}
              onPress={() =>
                router.push({ pathname: "/share", params: { text: mine.text, place } })
              }
            >
              <Icon name="share" color={busy ? colors.muted : colors.ink} />
            </IconButton>
            <IconButton
              accessibilityLabel={t("journal.remove")}
              variant="secondary"
              disabled={busy}
              onPress={() => void remove()}
            >
              <Icon name="trash" color={busy ? colors.muted : colors.ink} />
            </IconButton>
          </>
        ) : null}
      </View>
      {saved ? <Text accessibilityLiveRegion="polite">{t("journal.saved")}</Text> : null}
      {error ? (
        <Text color="vermilion" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export default function JournalScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [day, setDay] = useState<string | undefined>();

  const load = useCallback(async () => {
    try {
      await localFirst(
        `journal:${id}`,
        async () => {
          const [trip, { entries }, { stops }, me, { members }] = await Promise.all([
            api.unwrap(api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } })),
            api.unwrap(api.GET("/v1/trips/{tripId}/journal", { params: { path: { tripId: id } } })),
            api.unwrap(api.GET("/v1/trips/{tripId}/stops", { params: { path: { tripId: id } } })),
            api.unwrap(api.GET("/v1/me")),
            // Only for names and faces: a failure here must not hide the journal.
            api
              .unwrap(api.GET("/v1/trips/{tripId}/members", { params: { path: { tripId: id } } }))
              .catch(() => ({ members: [] as Member[] })),
          ]);
          return { trip, entries, stops, crew: members, me: me.id };
        },
        (d) => setState({ kind: "ready", ...d }),
      );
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

  const { start, end } = state.kind === "ready" ? state.trip.dates : {};
  const written = state.kind === "ready" ? state.entries : undefined;
  const { days, all } = useMemo(
    () =>
      shownDays(
        { ...(start && end ? { start, end } : null) },
        (written ?? []).map((e) => e.date),
      ),
    [start, end, written],
  );
  const current = day && all.includes(day) ? day : (days[0] ?? all[0]);

  const back = (
    <IconButton
      accessibilityLabel={t("journal.back")}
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
              {state.kind === "notFound" ? t("journal.notFound") : t("journal.loadError")}
            </Text>
            {state.kind === "error" ? (
              <Button label={t("journal.retry")} variant="secondary" onPress={() => void load()} />
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const { trip, entries, stops, crew, me } = state;
  const mine = entries.find((e) => e.date === current && e.authorUid === me);
  const others = entries.filter((e) => e.date === current && e.authorUid !== me);
  const plan = current ? stopsOn(stops, current) : [];

  function setMine(entry: Entry | undefined) {
    setState({
      kind: "ready",
      trip,
      stops,
      crew,
      me,
      entries: [
        ...entries.filter((e) => !(e.date === current && e.authorUid === me)),
        ...(entry ? [entry] : []),
      ],
    });
  }

  const head = (title?: ReactNode) =>
    current ? (
      <DayHead
        date={current}
        n={days.indexOf(current) + 1}
        count={days.length}
        destination={destinationNear(trip.destinations, plan[0])}
        locale={locale}
      >
        {title}
      </DayHead>
    ) : null;
  const planRow =
    plan.length > 0 ? (
      <View style={{ gap: 8 }}>
        <Text variant="bodyStrong">{t("journal.plan")}</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -20 }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 4, gap: 10 }}
        >
          {plan.map((s, i) => (
            <View key={s.id} style={{ width: 96, alignItems: "center", gap: 8 }}>
              <PhotoStamp
                photo={s.place.photo}
                icon={kindIcon(s.place.category, "pin")}
                tint={i % 2 ? colors.gold : colors.matcha}
                size={88}
                tilt={i % 2 ? 3 : -3}
              />
              <Text variant="caption" color="ink" style={{ textAlign: "center" }}>
                {s.place.name ?? ""}
              </Text>
            </View>
          ))}
        </ScrollView>
      </View>
    ) : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader
          title={t("journal.title")}
          subtitle={trip.title}
          backLabel={t("journal.back")}
          onBack={() => router.back()}
          scene="memories"
        />

        {days.length === 0 ? (
          <SetDates tripId={id} note={t("journal.noDates")} canEdit={trip.role !== "viewer"} />
        ) : null}
        {!current ? null : (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              accessibilityLabel={t("journal.daysLabel")}
              contentContainerStyle={{ gap: 8 }}
            >
              {all.map((d) => (
                <Chip
                  key={d}
                  label={t(days.includes(d) ? "journal.dayTab" : "journal.outsideTab", {
                    n: days.indexOf(d) + 1,
                    date: formatDate(isoToDate(d), locale, { timeZone: "UTC" }),
                  })}
                  selected={d === current}
                  onPress={() => setDay(d)}
                />
              ))}
            </ScrollView>

            {trip.role === "viewer" ? (
              <>
                {head()}
                {planRow}
              </>
            ) : (
              <DayEntry
                key={current}
                tripId={id}
                place={trip.destinations[0]?.name ?? ""}
                date={current}
                mine={mine}
                plan={plan}
                head={head}
                onChange={setMine}
              >
                {planRow}
              </DayEntry>
            )}

            {others.length > 0 ? (
              <Text variant="title" heading>
                {t("journal.fromCrew")}
              </Text>
            ) : null}
            {others.map((e) => {
              const author = crew.find((m) => m.uid === e.authorUid);
              return (
                <Card key={e.authorUid} style={{ gap: 10 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <Avatar seed={author?.avatarSeed} size={36} />
                    <Text variant="bodyStrong" style={{ flex: 1 }}>
                      {author?.displayName || t("members.former")}
                    </Text>
                    {e.mood && moods.includes(e.mood as Mood) ? (
                      <MoodFace mood={e.mood as Mood} />
                    ) : null}
                  </View>
                  {e.title ? <Text variant="title">{e.title}</Text> : null}
                  <Polaroids pictures={picturesOf(e)} />
                  {e.text ? <Text variant="handwriting">{e.text}</Text> : null}
                </Card>
              );
            })}
            <PhotoCredits
              photos={plan.map((s) => ({ name: s.place.name ?? "", photo: s.place.photo }))}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
