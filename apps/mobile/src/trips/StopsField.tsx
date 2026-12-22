import { useRef, useState, type ComponentRef } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
} from "react-native";

import { useTranslation } from "@/i18n";
import { PhotoCredits, PhotoStamp } from "@/photos/PlacePhoto";
import { useCityPhotos } from "@/photos/useCityPhotos";
import { useDestinationSearch } from "@/places/usePlaceSearch";
import { useTheme } from "@/theme";
import { ListGroup, ListRow, Text } from "@/ui";
import { Icon } from "@/ui/icons";

import { whereabouts } from "./countries";
import {
  countryName,
  sameDestination,
  suggestedDestinations,
  type Destination,
} from "./destinations";
import type { Gap } from "./gaps";
import { useNextPlaces } from "./useNextPlaces";

/** `severalTimeZones` marks a country whose `timeZone` is only the one at its middle. */
export type PickedStop = Destination & { severalTimeZones?: boolean };

/** What the API stores of a picked stop. */
export function toDestination(stop: PickedStop): Destination {
  const destination = { ...stop };
  delete destination.severalTimeZones;
  return destination;
}

export interface StopsFieldProps {
  stops: PickedStop[];
  onChange: (stops: PickedStop[]) => void;
  /** Empty days in the plan, whose surroundings are suggested first. */
  gaps?: Gap[] | undefined;
  /** Scroll it up here, so the results stay clear of the keyboard. */
  onFocus: () => void;
}

/** Where a trip goes: one box that holds the stops picked so far and searches for the next one. */
export function StopsField({ stops, onChange, gaps, onFocus }: StopsFieldProps) {
  const { t } = useTranslation();
  const { colors, fontFamily, hitArea } = useTheme();
  const cityPhoto = useCityPhotos();
  const { fontScale } = useWindowDimensions();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [query, setQuery] = useState("");
  const { found, status, offline } = useDestinationSearch(query);

  const q = query.trim().toLowerCase();
  const picked = (d: Destination) => stops.some((s) => sameDestination(s, d));
  const { next, loading, from } = useNextPlaces(stops, gaps);
  const hint = {
    start: "newTrip.destinationHint",
    style: "newTrip.styleHint",
    guide: gaps?.length
      ? "newTrip.gapsHint"
      : stops.length > 1
        ? "newTrip.alongHint"
        : "newTrip.nextHint",
  } as const;
  const row = useRef<ComponentRef<typeof ScrollView>>(null);
  const suggested = next.map(({ destination, photo }) => ({
    ...destination,
    photo: photo ?? cityPhoto([destination]),
  }));
  // The ones we know show at once, and without a connection.
  const known = q
    ? suggestedDestinations.filter((d) => !picked(d) && d.name.toLowerCase().startsWith(q))
    : [];
  const matches = [
    ...known.map((d) => ({ stop: d as PickedStop, area: countryName(d.countryCode) })),
    ...found
      .filter(
        (m) => !picked(m.destination) && !known.some((d) => sameDestination(d, m.destination)),
      )
      .map((m) => ({
        stop: { ...m.destination, severalTimeZones: m.severalTimeZones },
        area: m.area ?? "",
      })),
  ];

  function add(stop: PickedStop) {
    onChange([...stops, stop]);
    setQuery("");
    row.current?.scrollTo({ x: 0, animated: false }); // the best of the new ones come first
  }

  return (
    <>
      <Pressable
        accessible={false}
        onPress={() => input.current?.focus()}
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          minHeight: 56,
          padding: 8,
          borderRadius: 20,
          borderWidth: 2,
          borderColor: colors.ink,
          backgroundColor: colors.surface,
        }}
      >
        {stops.map((d) => (
          <Pressable
            key={`${d.name}-${d.countryCode}`}
            accessibilityRole="button"
            accessibilityLabel={t("newTrip.remove", { place: d.name })}
            hitSlop={6}
            onPress={() => onChange(stops.filter((s) => !sameDestination(s, d)))}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              maxWidth: "100%",
              backgroundColor: colors.indigo,
              borderRadius: 14,
              paddingVertical: 8,
              paddingLeft: 14,
              paddingRight: 8,
            }}
          >
            <Text variant="bodyStrong" color="white" style={{ flexShrink: 1 }}>
              {d.name}
            </Text>
            <Icon name="close" size={14} color={colors.white} />
          </Pressable>
        ))}
        <TextInput
          ref={input}
          accessibilityLabel={t("newTrip.searchLabel")}
          placeholder={t("newTrip.addStop")}
          placeholderTextColor={colors.muted}
          value={query}
          onChangeText={setQuery}
          onFocus={onFocus}
          autoCorrect={false}
          returnKeyType="search"
          maxLength={80}
          style={{
            flexGrow: 1,
            flexBasis: 130,
            minHeight: hitArea.min,
            paddingHorizontal: 8,
            paddingVertical: 4,
            color: colors.ink,
            fontFamily: fontFamily.body,
            fontSize: 16,
          }}
        />
      </Pressable>

      {q ? (
        <>
          <ListGroup>
            {matches.map(({ stop, area }) => (
              <ListRow
                key={`${stop.name}-${stop.countryCode}-${area}`}
                icon="pin"
                label={stop.name}
                detail={whereabouts(
                  // A whole country is its own country.
                  stop.name === countryName(stop.countryCode) ? undefined : stop.countryCode,
                  area,
                )}
                end={<Icon name="plus" size={20} color={colors.link} />}
                onPress={() => add(stop)}
              />
            ))}
          </ListGroup>
          {status === "loading" ? (
            <ActivityIndicator accessibilityLabel={t("newTrip.searching")} color={colors.link} />
          ) : status === "failed" ? (
            <Text color="muted" accessibilityLiveRegion="polite">
              {t(offline ? "newTrip.searchOffline" : "newTrip.searchFailed")}
            </Text>
          ) : status === "done" && matches.length === 0 ? (
            <Text color="muted" accessibilityLiveRegion="polite">
              {t("newTrip.noMatch", { query: query.trim() })}
            </Text>
          ) : null}
          {found.length > 0 ? <Text variant="caption">{t("addPlace.search.credit")}</Text> : null}
        </>
      ) : (
        <>
          {suggested.length > 0 || loading ? <Text color="muted">{t(hint[from])}</Text> : null}
          {loading && suggested.length === 0 ? (
            <ActivityIndicator
              accessibilityLabel={t("newTrip.nextLoading")}
              color={colors.indigo}
            />
          ) : null}
          <ScrollView
            ref={row}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ marginHorizontal: -20 }}
            contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 4, gap: 4 }}
          >
            {suggested.map(({ photo, ...d }, i) => (
              <Pressable
                key={`${d.name}-${d.countryCode}`}
                accessibilityRole="button"
                accessibilityLabel={d.name}
                onPress={() => add(d)}
                style={({ pressed }) => ({
                  width: 96 * Math.min(fontScale, 1.5),
                  alignItems: "center",
                  gap: 8,
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <PhotoStamp
                  photo={photo}
                  icon="pin"
                  tint={i % 2 ? colors.gold : colors.matcha}
                  size={92}
                  tilt={i % 2 ? 3 : -3}
                />
                <Text variant="caption" color="ink" style={{ textAlign: "center" }}>
                  {d.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          {from === "guide" && suggested.length > 0 ? (
            <Text variant="caption" style={{ textAlign: "center" }}>
              {t("newTrip.nextCredit")}
            </Text>
          ) : null}
          <PhotoCredits photos={suggested} />
        </>
      )}
    </>
  );
}
