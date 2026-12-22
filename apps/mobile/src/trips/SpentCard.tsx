import { formatMoney } from "@voyagami/locale";
import { View } from "react-native";

import type { components } from "@voyagami/api-client";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Text, useLargeText } from "@/ui";

import { RateEstimate } from "./LiveRate";
import type { useRate } from "./useRate";

/** What the trip has cost: the total, what is left, and one bar cut up by category with its key. */
export function SpentCard({
  budget,
  people,
  locale,
  homeRate,
}: {
  budget: components["schemas"]["BudgetSummary"];
  /** How many share the trip. The spend for each shows from two up. */
  people: number;
  locale: string;
  homeRate: ReturnType<typeof useRate>;
}) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const large = useLargeText();
  const { currency, spentMinor: total, targetMinor, remainingMinor, overBudget } = budget;
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const inks = [
    colors.indigoSoft,
    colors.goldBright,
    colors.vermilion,
    colors.matchaBright,
    colors.white,
  ];
  const whole = Math.max(total, targetMinor ?? 0);
  return (
    <View
      style={{ borderRadius: radius.card + 4, padding: 20, gap: 14, backgroundColor: colors.night }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 10 }}>
        <View style={{ flexGrow: 1, flexShrink: 1, gap: 2 }}>
          <Text variant="caption" color="chipOff">
            {t("money.total")}
          </Text>
          <Text
            variant="display"
            color="white"
            heading
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{ fontSize: 36, lineHeight: 42 }}
          >
            {money(total)}
          </Text>
          <RateEstimate minor={total} quote={homeRate} color="chipOff" />
          {targetMinor !== undefined && remainingMinor !== undefined ? (
            <Text
              variant="caption"
              color={overBudget ? "goldBright" : "chipOff"}
              accessibilityLiveRegion="polite"
            >
              {t(overBudget ? "money.budget.over" : "money.budget.left", {
                amount: money(Math.abs(remainingMinor)),
                target: money(targetMinor),
              })}
            </Text>
          ) : null}
        </View>
        {people > 1 && total > 0 ? (
          <View
            style={{
              borderRadius: radius.pill,
              paddingHorizontal: 12,
              paddingVertical: 6,
              backgroundColor: colors.vermilion,
            }}
          >
            <Text variant="caption" color="ink" style={{ fontWeight: "800" }}>
              {t("money.each", { amount: money(Math.round(total / people)) })}
            </Text>
          </View>
        ) : null}
      </View>
      {whole > 0 ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            flexDirection: "row",
            gap: 3,
            height: 12,
            borderRadius: 6,
            overflow: "hidden",
            backgroundColor: "rgba(255,255,255,0.14)",
          }}
        >
          {budget.byCategory.map((c, i) => (
            <View
              key={c.category}
              style={{
                width: `${(c.spentMinor / whole) * 100}%`,
                backgroundColor: inks[i % inks.length],
              }}
            />
          ))}
        </View>
      ) : null}
      {budget.byCategory.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 8 }}>
          {budget.byCategory.map((c, i) => {
            const name = c.category
              ? t(`addExpense.categories.${c.category}`, { defaultValue: c.category })
              : t("money.budget.noCategory");
            return (
              <View
                key={c.category}
                accessible
                accessibilityLabel={`${name}, ${money(c.spentMinor)}`}
                style={{
                  flexGrow: 1,
                  flexBasis: large ? "100%" : "44%",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 3,
                    backgroundColor: inks[i % inks.length],
                  }}
                />
                <Text variant="caption" color="white" style={{ flex: 1 }}>
                  {name}
                </Text>
                <Text variant="caption" color="white" style={{ fontWeight: "800" }}>
                  {money(c.spentMinor)}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
