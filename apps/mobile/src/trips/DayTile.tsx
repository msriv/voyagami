import { formatDate, formatWeekday } from "@voyagami/locale";
import { Pressable } from "react-native";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Text } from "@/ui";
import { pressFeedback } from "@/ui/buttonStyles";
import { useReducedMotion } from "@/ui/useReducedMotion";

import { isoToDate } from "./dates";

const UTC = { timeZone: "UTC" };

/** One day of a trip as a small tile: its weekday over its date. */
export function DayTile({
  date,
  n,
  locale,
  selected = false,
  starts = [],
  onPress,
}: {
  date: string;
  /**
   * The day's number in the trip, from 1. Read out, since the tile only shows the date. Left out for a
   * day outside the trip's dates.
   */
  n?: number | undefined;
  locale: string;
  selected?: boolean;
  /** Names of the countries the plan enters on this day. */
  starts?: string[] | undefined;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const at = isoToDate(date);
  const [first] = formatDate(at, locale, UTC).match(/\d+/) ?? [String(at.getUTCDate())];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        n
          ? t("itinerary.dayTab", { n, date: formatDate(at, locale, UTC) })
          : t("itinerary.outsideTab", { date: formatDate(at, locale, UTC) }),
        ...(starts.length > 0 ? [t("itinerary.starts", { countries: starts.join(", ") })] : []),
      ].join(". ")}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        // As tall as the tallest tile in the row, which is one that names a country.
        flexGrow: 1,
        minWidth: 58,
        minHeight: 60,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 18,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: selected ? colors.night : n ? colors.surface : "transparent",
        ...(n ? null : { borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.muted }),
        ...pressFeedback(pressed, reduceMotion),
      })}
    >
      <Text variant="caption" color={selected ? "quiet" : "muted"} style={{ fontSize: 11 }}>
        {formatWeekday(at, locale, UTC).toUpperCase()}
      </Text>
      <Text variant="title" color={selected ? "white" : "ink"} style={{ fontSize: 19 }}>
        {first}
      </Text>
      {starts.map((name, i) => (
        <Text
          key={`${name}-${i}`}
          variant="caption"
          color={selected ? "white" : "link"}
          style={{ fontSize: 11, lineHeight: 15, fontWeight: "800" }}
        >
          {name}
        </Text>
      ))}
    </Pressable>
  );
}
