import { View } from "react-native";

import { useTranslation } from "@/i18n";
import { useTheme, type ColorName } from "@/theme";
import { Card, Text } from "@/ui";
import { Icon, type IconName } from "@/ui/icons";

export const TRIAL_DAYS = 7;

/** What happens when in the free week. The reminder goes out two days before the end. */
const STEPS: {
  key: "today" | "remind" | "end";
  icon: IconName;
  tint: "accent" | "gold" | "indigo";
}[] = [
  { key: "today", icon: "crown", tint: "accent" },
  { key: "remind", icon: "bell", tint: "gold" },
  { key: "end", icon: "wallet", tint: "indigo" },
];

/** How the free week works, as a small timeline. */
export function TrialWeek() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const onTint = { accent: "night", gold: "ink", indigo: "white" } as const satisfies Record<
    string,
    ColorName
  >;
  const tints = { accent: colors.vermilion, gold: colors.gold, indigo: colors.indigo };
  return (
    <Card style={{ gap: 0 }}>
      <Text variant="title" heading style={{ marginBottom: 12 }}>
        {t("plans.week.title")}
      </Text>
      {STEPS.map(({ key, icon, tint }, i) => (
        <View key={key} accessible style={{ flexDirection: "row", gap: 14 }}>
          <View style={{ alignItems: "center" }}>
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: 14,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: tints[tint],
              }}
            >
              <Icon name={icon} size={20} color={colors[onTint[tint]]} />
            </View>
            {i < STEPS.length - 1 ? (
              <View style={{ flex: 1, minHeight: 14, width: 2, backgroundColor: colors.line }} />
            ) : null}
          </View>
          <View style={{ flex: 1, gap: 2, paddingBottom: i < STEPS.length - 1 ? 16 : 0 }}>
            <Text variant="bodyStrong">{t(`plans.week.${key}.when`)}</Text>
            <Text>{t(`plans.week.${key}.what`)}</Text>
          </View>
        </View>
      ))}
    </Card>
  );
}
