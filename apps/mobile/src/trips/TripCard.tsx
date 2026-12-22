import { formatDate } from "@voyagami/locale";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { PhotoCredit, PhotoStamp, PlacePhoto } from "@/photos/PlacePhoto";
import type { Photo } from "@/photos/useCityPhotos";
import { Card, Dashes, Text, WavePattern } from "@/ui";
import { Icon } from "@/ui/icons";

import { daysBetween, isoToDate } from "./dates";
import { countdown, type Trip } from "./summary";
import type { TripGlance } from "./useTripGlance";

export interface TripCardProps {
  trip: Trip;
  locale: string;
  today: string;
  /** The next trip gets the big card. */
  featured?: boolean;
  /** Where the trip goes. Undefined while we do not know yet, null when there is none. */
  photo?: Photo | null | undefined;
  /** What the big card says beyond the trip itself, once known. */
  glance?: TripGlance;
  /** Tilt of the small photo stamp, in degrees. */
  tilt?: number;
}

export function TripCard({
  trip,
  locale,
  today,
  featured = false,
  photo,
  glance,
  tilt = -4,
}: TripCardProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, radius } = useTheme();
  const { start, end, flexible } = trip.dates;
  const dates =
    start && end
      ? t("home.dateRange", {
          start: formatDate(isoToDate(start), locale, { timeZone: "UTC" }),
          end: formatDate(isoToDate(end), locale, { timeZone: "UTC", withYear: true }),
        })
      : t("home.flexibleDays", { count: flexible?.days ?? 0 });
  const places = trip.destinations.map((d) => d.name).join(t("home.listSeparator"));
  const c = countdown(trip, today);
  const when =
    c.kind === "ongoing"
      ? t("home.ongoing")
      : c.kind === "in"
        ? c.days === 0
          ? t("home.startsToday")
          : t("home.inDays", { count: c.days })
        : undefined;
  const travellers = glance?.travellers
    ? t("home.travellers", { count: glance.travellers })
    : undefined;
  const length = start && end ? daysBetween(start, end) : 0;
  const planned =
    glance?.planned !== undefined && length > 0
      ? t("home.daysPlanned", { done: glance.planned, count: length })
      : undefined;
  const todos = glance?.todos ? t("home.todosForYou", { count: glance.todos }) : undefined;
  const label = [trip.title, places, dates, travellers, when, planned, todos]
    .filter(Boolean)
    .join(". ");

  const open = () => router.push(`/trips/${trip.id}`);
  if (!featured) {
    return (
      <Card style={{ padding: 0 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={open}
          style={{ flexDirection: "row", alignItems: "center", gap: 14, padding: 14 }}
        >
          <PhotoStamp photo={photo} icon="flag" size={72} tilt={tilt} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="title">{trip.title}</Text>
            {places !== trip.title ? <Text color="muted">{places}</Text> : null}
            <Text variant="caption">
              {[dates, when].filter(Boolean).join(t("home.listSeparator"))}
            </Text>
          </View>
          <Icon name="forward" size={18} color={colors.muted} />
        </Pressable>
      </Card>
    );
  }
  const country = trip.destinations[0]?.countryCode;
  return (
    <View
      style={{
        backgroundColor: colors.indigo,
        borderRadius: radius.card + 4,
        overflow: "hidden",
      }}
    >
      <WavePattern opacity={0.09} />
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={open}>
        <View>
          <PlacePhoto
            photo={photo}
            height={PHOTO_HEIGHT}
            fallback="bay"
            ground={colors.indigo}
            credit={false}
            style={{ backgroundColor: colors.matcha }}
          />
          <View
            style={{
              position: "absolute",
              top: 16,
              left: 16,
              backgroundColor: colors.gold,
              borderRadius: radius.pill,
              paddingHorizontal: 11,
              paddingVertical: 5,
            }}
          >
            <Text variant="caption" color="ink" style={{ letterSpacing: 0.5 }}>
              {t("home.upNext").toUpperCase()}
            </Text>
          </View>
        </View>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "flex-end",
            justifyContent: "space-between",
            gap: 12,
            padding: 22,
            paddingTop: 8,
          }}
        >
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 170, gap: 6 }}>
            <Text variant="display" color="white" style={{ fontSize: 28, lineHeight: 31 }}>
              {trip.title}
            </Text>
            <Text color="white" style={{ fontSize: 14, lineHeight: 20 }}>
              {[dates, travellers].filter(Boolean).join(" · ")}
            </Text>
            {places !== trip.title ? (
              <Text color="white" style={{ fontSize: 14, lineHeight: 20 }}>
                {places}
              </Text>
            ) : null}
            {todos ? (
              <View
                style={{
                  alignSelf: "flex-start",
                  marginTop: 4,
                  paddingHorizontal: 11,
                  paddingVertical: 5,
                  borderRadius: radius.pill,
                  backgroundColor: "rgba(255,255,255,0.16)",
                }}
              >
                <Text variant="caption" color="white">
                  {todos}
                </Text>
              </View>
            ) : null}
          </View>
          {c.kind === "in" && c.days > 0 ? (
            <View style={{ alignItems: "flex-end" }}>
              <Text variant="display" color="goldBright" style={{ fontSize: 44, lineHeight: 46 }}>
                {c.days}
              </Text>
              <Text variant="caption" color="white">
                {t("home.daysToGo", { count: c.days })}
              </Text>
            </View>
          ) : when ? (
            <Text variant="title" color="goldBright">
              {when}
            </Text>
          ) : null}
        </View>
        {planned ? (
          <View style={{ paddingHorizontal: 22, paddingBottom: 20, gap: 14 }}>
            <Dashes color="rgba(255,255,255,0.35)" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <View
                style={{
                  flexGrow: 1,
                  flexBasis: 120,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: "rgba(255,255,255,0.25)",
                }}
              >
                <View
                  style={{
                    width: `${((glance?.planned ?? 0) / length) * 100}%`,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: colors.vermilion,
                  }}
                />
              </View>
              <Text variant="caption" color="white">
                {planned}
              </Text>
            </View>
          </View>
        ) : null}
      </Pressable>
      {country ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={{ position: "absolute", top: 14, right: 16 }}
        >
          <CountryStamp code={country} />
        </View>
      ) : null}
      {photo ? (
        <View
          pointerEvents="box-none"
          style={{ position: "absolute", top: 0, left: 0, right: 0, height: PHOTO_HEIGHT - 14 }}
        >
          <PhotoCredit photo={photo} />
        </View>
      ) : null}
    </View>
  );
}

const PHOTO_HEIGHT = 176;

/** The country's two letters on an airmail stamp. */
function CountryStamp({ code }: { code: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        minWidth: 54,
        minHeight: 62,
        paddingHorizontal: 4,
        backgroundColor: colors.surface,
        borderRadius: 6,
        borderWidth: 3,
        borderColor: colors.vermilion,
        borderStyle: "dashed",
        transform: [{ rotate: "6deg" }],
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text variant="display" style={{ fontSize: 20, lineHeight: 24 }}>
        {code}
      </Text>
    </View>
  );
}
