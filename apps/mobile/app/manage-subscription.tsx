import { formatDate } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { usePlanPrices } from "@/plans/prices";
import { TRIAL_DAYS } from "@/plans/TrialWeek";
import { useTheme } from "@/theme";
import { Button, Card, ListGroup, ListRow, ScreenHeader, Text, useLargeText } from "@/ui";

/** Where each store lets a person change or cancel a subscription. */
const STORE_PAGE = Platform.select({
  ios: "https://apps.apple.com/account/subscriptions",
  default: "https://play.google.com/store/account/subscriptions",
});

/** The plan you have, how to change or cancel it in plain words, and restore purchases. */
export default function ManageSubscriptionScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const large = useLargeText();
  const { api } = useAuth();
  const router = useRouter();
  const prices = usePlanPrices();
  const [plan, setPlan] = useState<string | undefined>();
  const [sub, setSub] = useState<components["schemas"]["SubscriptionInfo"] | undefined>();
  const [notice, setNotice] = useState<string | undefined>();

  useEffect(() => {
    api
      .unwrap(api.GET("/v1/me/entitlements"))
      .then((e) => {
        setPlan(e.plan);
        setSub(e.subscription);
      })
      .catch(() => setPlan(undefined));
  }, [api]);

  const subLine = (s: components["schemas"]["SubscriptionInfo"]): string => {
    const date = s.endsAt
      ? formatDate(new Date(s.endsAt), getLocales()[0]?.languageTag ?? "en", { withYear: true })
      : undefined;
    if (s.state === "trial")
      return date ? t("manageSub.trialEnds", { date }) : t("manageSub.trial");
    if (!date) return t("manageSub.subscribed");
    return t(s.willRenew ? "manageSub.renews" : "manageSub.endsOn", { date });
  };

  const period = sub?.productId?.includes("monthly")
    ? t("manageSub.monthly")
    : sub?.productId?.includes("yearly")
      ? t("manageSub.yearly")
      : undefined;

  /** Days of the free week that are left, today included. */
  const left =
    sub?.state === "trial" && sub.endsAt
      ? Math.min(
          TRIAL_DAYS,
          Math.max(0, Math.ceil((new Date(sub.endsAt).getTime() - Date.now()) / 86_400_000)),
        )
      : undefined;

  const restore = () =>
    prices.restore
      ? void prices
          .restore()
          .then(() => setNotice(t("plans.restored")))
          .catch(() => setNotice(t("plans.restoreFailed")))
      : setNotice(t("plans.restoreUnavailable"));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <ScreenHeader
          title={t("manageSub.title")}
          backLabel={t("plans.back")}
          onBack={() => router.back()}
          scene="balloon"
        />

        <View
          style={{
            gap: 8,
            padding: 20,
            borderRadius: radius.card,
            backgroundColor: colors.indigo,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <Text variant="caption" color="white">
              {t("manageSub.current")}
            </Text>
            {left !== undefined ? (
              <View
                style={{
                  borderRadius: 14,
                  paddingHorizontal: 12,
                  paddingVertical: 4,
                  backgroundColor: colors.gold,
                }}
              >
                <Text variant="bodyStrong" style={{ fontSize: 14, lineHeight: 20 }}>
                  {t("manageSub.daysLeft", { count: left })}
                </Text>
              </View>
            ) : null}
          </View>
          <Text variant={large ? "title" : "display"} color="white" heading>
            {plan === "plus" ? t("plans.plus") : t("plans.free")}
          </Text>
          {left !== undefined ? (
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ flexDirection: "row", gap: 4, paddingVertical: 4 }}
            >
              {Array.from({ length: TRIAL_DAYS }, (_, n) => (
                <View
                  key={n}
                  style={{
                    flex: 1,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: n < TRIAL_DAYS - left ? colors.white : "rgba(255,255,255,0.3)",
                  }}
                />
              ))}
            </View>
          ) : null}
          <Text color="white">
            {plan === "plus" ? t("manageSub.plusNote") : t("manageSub.freeNote")}
          </Text>
          {sub && period ? <Text color="white">{period}</Text> : null}
          {sub ? (
            <Text color="white" accessibilityLiveRegion="polite">
              {subLine(sub)}
            </Text>
          ) : null}
          {sub?.billingIssue ? (
            <Text variant="bodyStrong" color="goldBright" accessibilityLiveRegion="polite">
              {t("manageSub.billingIssue")}
            </Text>
          ) : null}
        </View>

        <Card style={{ gap: 8 }}>
          <Text variant="bodyStrong" heading>
            {t("manageSub.cancelTitle")}
          </Text>
          <Text>{t("manageSub.cancelBody")}</Text>
          <Text variant="caption">{t("manageSub.keepData")}</Text>
          <Button
            label={t("manageSub.openStore")}
            icon="open"
            variant="secondary"
            fullWidth
            onPress={() => void Linking.openURL(STORE_PAGE)}
          />
        </Card>

        <ListGroup>
          {sub?.state === "trial" ? (
            <ListRow
              label={t("manageSub.trialEndLink")}
              icon="clock"
              tint={colors.gold}
              onPress={() => router.push("/trial-end")}
            />
          ) : null}
          <ListRow label={t("plans.restore")} icon="refresh" onPress={restore} />
        </ListGroup>
        {notice ? <Text accessibilityLiveRegion="polite">{notice}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
