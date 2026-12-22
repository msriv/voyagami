import { formatMoney } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { View } from "react-native";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { displayTime } from "@/trips/stops";
import { Avatar, Text } from "@/ui";
import { Icon } from "@/ui/icons";

import { DEMO_CREW, DEMO_CURRENCY, DEMO_EXPENSES, demoMoney, type DemoStop } from "./demoTrip";

const locale = () => getLocales()[0]?.languageTag ?? "en";

/** One stop of the sample trip: time, icon, name, note and how long. Read-only, so not a button. */
export function DemoStopRow({ stop, compact = false }: { stop: DemoStop; compact?: boolean }) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const time = displayTime(stop.time, locale());
  const name = t(`demo.stops.${stop.key}.name`);
  const note = t(`demo.stops.${stop.key}.note`);
  return (
    <View
      accessible
      accessibilityLabel={t("demo.stopLabel", { time, name, minutes: stop.minutes, note })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        backgroundColor: colors.surface,
        borderRadius: radius.card,
        padding: compact ? 10 : 14,
      }}
    >
      <View
        style={{
          width: compact ? 36 : 44,
          height: compact ? 36 : 44,
          borderRadius: 14,
          backgroundColor: colors.matcha,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={stop.icon} size={compact ? 18 : 22} color={colors.ink} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="caption" style={{ fontWeight: "700", color: colors.link }}>
          {[time, t("demo.minutes", { count: stop.minutes })].join(t("home.listSeparator"))}
        </Text>
        <Text variant="bodyStrong">{name}</Text>
        {compact ? null : <Text variant="caption">{note}</Text>}
      </View>
    </View>
  );
}

/** Overlapping avatars of the sample crew. */
export function DemoCrew({ ring }: { ring: string }) {
  return (
    <View accessible accessibilityLabel={DEMO_CREW.join(", ")} style={{ flexDirection: "row" }}>
      {DEMO_CREW.map((name, i) => (
        <View key={name} style={{ marginLeft: i === 0 ? 0 : -10 }}>
          <Avatar seed={name} size={36} ring={ring} />
        </View>
      ))}
    </View>
  );
}

/** Total spent and even share, with who paid what underneath unless compact. */
export function DemoMoney({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const money = (minor: number) => formatMoney(minor, DEMO_CURRENCY, locale());
  const { total, share } = demoMoney();
  return (
    <View style={{ backgroundColor: colors.gold, borderRadius: radius.card, padding: 14, gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="wallet" size={20} color={colors.ink} />
        <Text variant="bodyStrong" style={{ flex: 1 }}>
          {t("demo.moneyTotal", { total: money(total) })}
        </Text>
      </View>
      <Text variant="caption" color="ink">
        {t("demo.moneyShare", { share: money(share) })}
      </Text>
      {compact
        ? null
        : DEMO_EXPENSES.map((e) => (
            <Text key={e.key} variant="caption" color="ink">
              {`${t(`demo.expenses.${e.key}`)}: ${t("demo.paidBy", {
                name: DEMO_CREW[e.paidBy] ?? "",
                amount: money(e.amountMinor),
              })}`}
            </Text>
          ))}
    </View>
  );
}

/** A handwritten journal line on a slightly tilted paper card. */
export function DemoJournal() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderRadius: 6,
        padding: 14,
        transform: [{ rotate: "-1.5deg" }],
        borderLeftWidth: 4,
        borderLeftColor: colors.vermilion,
      }}
    >
      <Text variant="handwriting">{t("demo.journal")}</Text>
    </View>
  );
}
