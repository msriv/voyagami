import { Pressable, View } from "react-native";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { IconButton, Text } from "@/ui";
import { Icon } from "@/ui/icons";

import { DateRangePicker } from "./DateRangePicker";
import type { DateRange } from "./dates";

/** The longest flexible trip. */
export const MAX_DAYS = 60;

export interface When {
  mode: "dates" | "flexible";
  range: DateRange;
  /** How many days, for flexible dates. */
  days: number;
}

/** What the API wants, or undefined until both days are picked. */
export function datesOf({ mode, range: { start, end }, days }: When) {
  if (mode === "flexible") return { flexible: { days } };
  return start && end ? { start, end } : undefined;
}

/** When a trip is: a calendar for its first and last day, or only how many days. */
export function TripDatesField({
  value,
  onChange,
  locale,
}: {
  value: When;
  onChange: (when: When) => void;
  locale: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { mode, range, days } = value;
  return (
    <View style={{ gap: 12 }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 8,
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <Text variant="title" heading>
          {t("newTrip.when")}
        </Text>
        <View
          style={{
            flexDirection: "row",
            backgroundColor: colors.surface,
            borderRadius: 22,
            padding: 4,
          }}
        >
          {(["dates", "flexible"] as const).map((m) => (
            <Pressable
              key={m}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === m }}
              hitSlop={4}
              onPress={() => onChange({ ...value, mode: m })}
              style={{
                minHeight: 40,
                paddingHorizontal: 16,
                borderRadius: 18,
                justifyContent: "center",
                backgroundColor: mode === m ? colors.night : "transparent",
              }}
            >
              <Text variant="bodyStrong" color={mode === m ? "white" : "ink"}>
                {t(`newTrip.${m}`)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      {mode === "dates" ? (
        <DateRangePicker
          value={range}
          onChange={(r) => onChange({ ...value, range: r })}
          locale={locale}
        />
      ) : (
        <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 14, gap: 8 }}>
          <Text variant="bodyStrong">{t("newTrip.flexibleDays")}</Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <IconButton
              accessibilityLabel={t("newTrip.fewerDays")}
              variant="secondary"
              disabled={days <= 1}
              onPress={() => onChange({ ...value, days: Math.max(1, days - 1) })}
            >
              <Text variant="title">{"−"}</Text>
            </IconButton>
            <Text variant="title" accessibilityLiveRegion="polite">
              {t("newTrip.daysCount", { count: days })}
            </Text>
            <IconButton
              accessibilityLabel={t("newTrip.moreDays")}
              variant="secondary"
              onPress={() => onChange({ ...value, days: Math.min(MAX_DAYS, days + 1) })}
            >
              <Icon name="plus" color={colors.ink} />
            </IconButton>
          </View>
        </View>
      )}
    </View>
  );
}
