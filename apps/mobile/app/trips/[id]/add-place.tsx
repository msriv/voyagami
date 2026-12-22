import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { NetworkError } from "@voyagami/api-client";

import { track } from "@/analytics/track";
import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { linkIn, useMapLink } from "@/places/useMapLink";
import { type PlaceResult, usePlaceSearch } from "@/places/usePlaceSearch";
import { PhotoStamp } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { announceAdded, undoStop } from "@/trips/added";
import { whereabouts } from "@/trips/countries";
import { daysInRange } from "@/trips/dates";
import { kindIcon } from "@/trips/kindIcons";
import { mapPins } from "@/trips/mapPins";
import { type LatLng, PinPicker, PinPreview } from "@/trips/PinMap";
import { loadPlan } from "@/trips/plan";
import { SetDates } from "@/trips/SetDates";
import { type SavedPlace, SavedPlaces, useSavedPlaces } from "@/trips/SavedPlaces";
import { parsePin, type Stop } from "@/trips/stops";
import type { Trip } from "@/trips/summary";
import { usePlanFields } from "@/trips/usePlanFields";
import {
  Button,
  Card,
  IconButton,
  Input,
  ListGroup,
  ListRow,
  PickerFields,
  ScreenHeader,
  SearchField,
  Text,
  choiceField,
} from "@/ui";
import { Icon } from "@/ui/icons";

const categories = [
  "sights",
  "food",
  "activity",
  "shopping",
  "stay",
  "transport",
  "other",
] as const;
type Category = (typeof categories)[number];

/** The place that is about to go on the plan. */
interface Draft {
  name: string;
  address: string;
  /** The country the pin is in, as an ISO code. Only shown: the API works it out itself. */
  countryCode?: string | undefined;
  category?: Category | undefined;
  pin?: LatLng | undefined;
  /** Set while it is still a place of ours. Changing it makes it a place of the person's own. */
  placeId?: string | undefined;
  note?: string | undefined;
  /** Set when it comes from the trip's saved places. It leaves them once it has a day. */
  savedId?: string | undefined;
}

/**
 * Add a place in two steps: find it with one search box that also takes a map link, then say when,
 * or save it for later without a day. `saved` opens it on one that was saved before.
 * What the search can't find is written in by hand.
 */
export default function AddPlaceScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const {
    id,
    date,
    saved: opened,
  } = useLocalSearchParams<{ id: string; date?: string; saved?: string }>();
  const saved = useSavedPlaces(id);
  const [plan, setPlan] = useState<{ trip: Trip; stops: Stop[] } | undefined>();
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | undefined>();
  const [byHand, setByHand] = useState(false);

  const load = useCallback(() => {
    // Without the trip the day that was asked for still works, so there is nothing to say.
    loadPlan(api, id, setPlan).catch(() => undefined);
  }, [api, id]);
  useEffect(load, [load]);

  const { start, end } = plan?.trip.dates ?? {};
  const days = start && end ? daysInRange(start, end) : date ? [date] : [];

  function choose(r: PlaceResult) {
    setDraft({
      name: r.name,
      address: r.address ?? "",
      countryCode: r.countryCode,
      category: r.category,
      pin: { lat: r.lat, lng: r.lng },
      placeId: r.placeId,
    });
    // A link can hold a pin with no name.
    setByHand(!r.name.trim());
  }

  const chooseSaved = useCallback((s: SavedPlace) => {
    const { name, address, category, countryCode, lat, lng, placeId } = s.place;
    setDraft({
      name: name ?? "",
      address: address ?? "",
      countryCode,
      category,
      // The API keeps 0,0 for "no pin yet".
      pin: lat !== undefined && lng !== undefined && (lat || lng) ? { lat, lng } : undefined,
      placeId,
      note: s.note,
      savedId: s.id,
    });
    setByHand(false);
  }, []);

  const [shownFor, setShownFor] = useState<string | undefined>();
  useEffect(() => {
    // Once: going back to the search must not open it again.
    const s = opened && opened !== shownFor ? saved?.find((x) => x.id === opened) : undefined;
    if (!s) return;
    setShownFor(opened);
    chooseSaved(s);
  }, [opened, shownFor, saved, chooseSaved]);

  function write(name: string, pin?: LatLng) {
    setDraft({ name, address: "", pin });
    setByHand(true);
  }

  const back = useCallback(() => {
    if (!draft) return false;
    setDraft(undefined);
    return true;
  }, [draft]);

  // Android's own back goes from the place to the search too.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", back);
      return () => sub.remove();
    }, [back]),
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: 20, gap: 16 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <ScreenHeader
            title={t("addPlace.title")}
            subtitle={plan?.trip.title}
            backLabel={t(draft ? "addPlace.backToSearch" : "addPlace.back")}
            onBack={() => {
              if (!back()) router.back();
            }}
            {...(draft || query ? null : { scene: "map" as const })}
          />
          {draft ? (
            <Details
              tripId={id}
              plan={plan}
              days={days}
              firstDay={date && days.includes(date) ? date : undefined}
              draft={draft}
              onDraft={setDraft}
              byHand={byHand}
              onByHand={() => setByHand(true)}
              onAdded={() => router.back()}
              onDates={load}
            />
          ) : (
            <>
              <Finder query={query} onQuery={setQuery} onChoose={choose} onWrite={write} />
              {query.trim() ? null : <SavedPlaces places={saved} onPress={chooseSaved} />}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

interface FinderProps {
  query: string;
  onQuery: (query: string) => void;
  onChoose: (place: PlaceResult) => void;
  onWrite: (name: string, pin?: LatLng) => void;
}

/** The first step: one search box, and what it finds as a list to pick from. */
function Finder({ query, onQuery, onChoose, onWrite }: FinderProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const link = linkIn(query);
  const pin = parsePin(query);
  const linkStatus = useMapLink(link, onChoose);
  const { found, status, offline } = usePlaceSearch(link || pin ? "" : query);
  const words = query.trim();
  const typed = words.length >= 2 && !link && !pin;

  const loading = linkStatus === "loading" || (status === "loading" && found.length === 0);
  const trouble =
    linkStatus === "none"
      ? t("addPlace.link.none")
      : linkStatus === "offline" || offline
        ? t("addPlace.search.offline")
        : status === "failed"
          ? t("addPlace.search.failed")
          : status === "done" && found.length === 0
            ? t("addPlace.search.none", { query: words })
            : undefined;

  return (
    <>
      <SearchField
        label={t("addPlace.search.label")}
        placeholder={t("addPlace.search.placeholder")}
        value={query}
        onChangeText={onQuery}
        maxLength={2000}
        autoFocus
      />
      {words ? null : <Text color="muted">{t("addPlace.search.intro")}</Text>}
      {loading ? (
        <View
          accessible
          accessibilityLiveRegion="polite"
          style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 4 }}
        >
          <ActivityIndicator color={colors.link} />
          <Text color="muted">{t(link ? "addPlace.link.reading" : "addPlace.search.loading")}</Text>
        </View>
      ) : trouble ? (
        <Text color="muted" accessibilityLiveRegion="polite">
          {trouble}
        </Text>
      ) : null}
      {found.length > 0 ? (
        <View style={{ gap: 8 }}>
          <ListGroup title={t("addPlace.search.results")}>
            {found.map((r, i) => (
              <ListRow
                key={`${r.placeId ?? r.name}-${i}`}
                icon={kindIcon(r.category, "pin")}
                start={
                  r.photo ? (
                    <PhotoStamp photo={r.photo} icon={kindIcon(r.category, "pin")} size={52} />
                  ) : undefined
                }
                label={r.name}
                detail={[
                  r.category ? t(`addPlace.categories.${r.category}`) : "",
                  whereabouts(r.countryCode, r.address),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                end={<Icon name="plus" size={18} color={colors.link} />}
                onPress={() => onChoose(r)}
              />
            ))}
          </ListGroup>
          <Text variant="caption" style={{ paddingHorizontal: 4 }}>
            {t("addPlace.search.credit")}
          </Text>
        </View>
      ) : null}
      {pin ? (
        <ListGroup>
          <ListRow
            icon="pin"
            label={t("addPlace.usePin")}
            detail={words}
            onPress={() => onWrite("", pin)}
          />
        </ListGroup>
      ) : null}
      {typed || linkStatus === "none" ? (
        <ListGroup>
          <ListRow
            icon="pencil"
            tint={colors.gold}
            label={typed ? t("addPlace.byHand", { name: words }) : t("addPlace.byHandBlank")}
            detail={t("addPlace.byHandHint")}
            onPress={() => onWrite(typed ? words : "")}
          />
        </ListGroup>
      ) : null}
    </>
  );
}

interface DetailsProps {
  tripId: string;
  plan: { trip: Trip; stops: Stop[] } | undefined;
  days: string[];
  /** The day the person came from. */
  firstDay: string | undefined;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  /** True when the name, address and pin are open to change. */
  byHand: boolean;
  onByHand: () => void;
  onAdded: () => void;
  /** Back from setting the trip's dates. */
  onDates: () => void;
}

/** The second step: the place, when to go, and a note. */
function Details({
  tripId,
  plan,
  days,
  firstDay,
  draft,
  onDraft,
  byHand,
  onByHand,
  onAdded,
  onDates,
}: DetailsProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const { dayField, timeField, lengthField } = usePlanFields();
  const today = new Date().toISOString().slice(0, 10);
  const [picked, setPicked] = useState(firstDay);
  const day = picked ?? (days.includes(today) ? today : days[0]);
  const [time, setTime] = useState("");
  const [length, setLength] = useState(0);
  const [note, setNote] = useState(draft.note ?? "");
  const [open, setOpen] = useState<string | undefined>();
  const [pinning, setPinning] = useState(false);
  const [busy, setBusy] = useState<"plan" | "saved" | undefined>();
  const [error, setError] = useState<string | undefined>();

  // Any change makes it a place of the person's own.
  const change = (part: Partial<Draft>) => onDraft({ ...draft, ...part, placeId: undefined });

  /** Runs one of the two ways to add, and leaves the screen when it worked. */
  async function send(which: "plan" | "saved", run: () => Promise<void>) {
    if (!draft.name.trim()) return setError(t("addPlace.errors.name"));
    setBusy(which);
    setError(undefined);
    try {
      await run();
      onAdded();
    } catch (e) {
      setError(
        t(e instanceof NetworkError ? "addPlace.errors.offline" : "addPlace.errors.generic"),
      );
      setBusy(undefined);
    }
  }

  const params = { path: { tripId } };
  const place = draft.placeId
    ? { placeId: draft.placeId }
    : {
        name: draft.name.trim(),
        // The API keeps 0,0 for "no pin yet".
        ...(draft.pin ?? { lat: 0, lng: 0 }),
        ...(draft.address.trim() ? { address: draft.address.trim() } : null),
        ...(draft.category ? { category: draft.category } : null),
      };
  const words = note.trim() ? { note: note.trim() } : null;

  const takeOff = async () => {
    if (!draft.savedId) return;
    await api.unwrap(
      api.DELETE("/v1/trips/{tripId}/saved/{savedId}", {
        params: { path: { tripId, savedId: draft.savedId } },
      }),
    );
  };

  const keep = () =>
    send("saved", async () => {
      await api.unwrap(api.POST("/v1/trips/{tripId}/saved", { params, body: { place, ...words } }));
    });

  const save = () =>
    send("plan", async () => {
      if (!day) return;
      const stop = await api.unwrap(
        api.POST("/v1/trips/{tripId}/stops", {
          params,
          body: {
            date: day,
            place,
            ...(time ? { startLocal: time } : null),
            ...(length ? { durationMin: length } : null),
            ...words,
          },
        }),
      );
      // It is on the plan now. Left in the saved places it can still be taken off by hand.
      await takeOff().catch(() => undefined);
      const name = draft.name.trim();
      announceAdded({
        tripId,
        message: t("added.place", { name }),
        undone: t("added.placeUndone", { name }),
        undo: () =>
          undoStop(
            api,
            stop,
            draft.savedId ? { place, ...(draft.note ? { note: draft.note } : null) } : undefined,
          ),
      });
      track("place_added", {
        tripId,
        source: "custom",
        ...(draft.category ? { placeGroup: draft.category } : null),
      });
    });

  const where = whereabouts(draft.countryCode, draft.address);
  const stops = plan?.stops ?? [];
  const nearby = mapPins(stops, day ? [day] : []);
  const around = draft.pin ? [draft.pin] : nearby.length > 0 ? nearby : mapPins(stops, days);

  return (
    <>
      <Card style={{ padding: 0, overflow: "hidden" }}>
        {draft.pin ? <PinPreview pin={draft.pin} /> : null}
        {byHand ? (
          <View style={{ padding: 16, gap: 12 }}>
            <Input
              label={t("addPlace.nameLabel")}
              value={draft.name}
              onChangeText={(name) => change({ name })}
              maxLength={200}
            />
            <Input
              label={t("addPlace.addressLabel")}
              value={draft.address}
              onChangeText={(address) => change({ address })}
              maxLength={300}
            />
            <View style={{ marginHorizontal: -14 }}>
              <ListRow
                icon="map"
                label={t(draft.pin ? "addPlace.movePin" : "addPlace.addPin")}
                detail={draft.pin ? undefined : t("addPlace.pinHint")}
                onPress={() => setPinning(true)}
              />
            </View>
          </View>
        ) : (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 16 }}>
            <View style={{ flex: 1 }}>
              <Text variant="title" heading>
                {draft.name}
              </Text>
              {where ? <Text variant="caption">{where}</Text> : null}
            </View>
            <IconButton
              accessibilityLabel={t("addPlace.change")}
              variant="secondary"
              onPress={onByHand}
            >
              <Icon name="pencil" size={20} color={colors.ink} />
            </IconButton>
          </View>
        )}
      </Card>

      <PickerFields
        open={open}
        onOpen={setOpen}
        fields={[
          ...(days.length > 0 ? [dayField({ days, value: day, onChange: setPicked })] : []),
          choiceField({
            key: "kind",
            label: t("addPlace.categoryLabel"),
            icon: kindIcon(draft.category, "star"),
            options: categories.map((c) => ({ key: c, label: t(`addPlace.categories.${c}`) })),
            value: draft.category,
            onChange: (category) => change({ category }),
            empty: t("addPlace.noCategory"),
            onClear: () => change({ category: undefined }),
          }),
          timeField({ value: time, onChange: setTime }),
          lengthField({ value: length, onChange: setLength }),
        ]}
      />

      <Input
        label={t("addPlace.noteLabel")}
        placeholder={t("itinerary.noteHint")}
        value={note}
        onChangeText={setNote}
        onFocus={() => setOpen(undefined)}
        maxLength={2000}
        multiline
      />
      {error ? (
        <Text color="vermilion" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {plan && days.length === 0 ? (
        <SetDates
          tripId={tripId}
          note={t("itinerary.noDates")}
          canEdit={plan.trip.role !== "viewer"}
          onReturn={onDates}
        />
      ) : (
        <Button
          label={t("addPlace.save")}
          fullWidth
          loading={busy === "plan"}
          disabled={!day || busy !== undefined}
          onPress={() => void save()}
        />
      )}
      <Button
        label={t(draft.savedId ? "saved.remove" : "saved.keep")}
        icon={draft.savedId ? "close" : "heart"}
        variant="ghost"
        style={{ alignSelf: "center" }}
        loading={busy === "saved"}
        disabled={busy !== undefined}
        onPress={() => void (draft.savedId ? send("saved", takeOff) : keep())}
      />

      {pinning ? (
        <PinPicker
          around={around}
          city={plan?.trip.destinations[0]?.name}
          onClose={() => setPinning(false)}
          onPick={(pin) => {
            change({ pin, countryCode: undefined });
            setPinning(false);
          }}
        />
      ) : null}
    </>
  );
}
