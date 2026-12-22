import { formatDate } from "@voyagami/locale";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { usePlanPrices } from "@/plans/prices";
import { markTrialEndSeen } from "@/plans/trialEnded";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { Button, Card, ScreenHeader, Text } from "@/ui";

type Entitlements = components["schemas"]["Entitlements"];

/** Counted features a person can be over after Plus ends, in the order the plans screen uses. */
const COUNTED = ["upcomingTrips", "askDrafts"] as const;
/** Counted features that show what a week with Plus was good for. */
const USED = ["bestOrder", "forwardedBookings", "journalPhotos", "askDrafts"] as const;
/** Features Free does not have at all. */
const FLAGS = [
  "multiCurrency",
  "liveCrewMap",
  "receiptScans",
  "offlineMaps",
  "gmailImport",
  "darkMode",
] as const;

/**
 * What happens when the free trial of Plus ends: shown before the end (from the
 * reminder push or Manage subscription) and once after it ends. Nothing is
 * deleted; anything over a Free limit becomes read-only.
 */
export default function TrialEndScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const prices = usePlanPrices();
  const { locale } = useProfile();
  const [me, setMe] = useState<Entitlements | undefined>();
  const [free, setFree] = useState<Entitlements["features"] | undefined>();

  useEffect(() => {
    api
      .unwrap(api.GET("/v1/me/entitlements"))
      .then((e) => {
        setMe(e);
        if (e.trialEndedAt) void markTrialEndSeen(e.trialEndedAt);
      })
      .catch(() => setMe(undefined));
    api
      .unwrap(api.GET("/v1/plans/free"))
      .then((e) => setFree(e.features))
      .catch(() => setFree(undefined));
  }, [api]);

  const ending = me?.subscription?.state === "trial";
  // A trial started in the store becomes a paid subscription unless the person cancels it there.
  const renews = ending && Boolean(me?.subscription?.willRenew);
  const ended = !ending && me?.plan !== "plus" && Boolean(me?.trialEndedAt);
  const when = ending ? me?.subscription?.endsAt : me?.trialEndedAt;
  const date = when ? formatDate(new Date(when), locale, { withYear: true }) : undefined;

  const changes: string[] = [];
  if (free && me) {
    for (const k of COUNTED) {
      const limit = free[k]?.limit;
      const used = me.features[k]?.used ?? 0;
      if (limit !== undefined && limit >= 0 && used > limit) {
        changes.push(t("trialEnd.overLimit", { name: t(`plans.compare.rows.${k}`), used, limit }));
      }
    }
    for (const k of FLAGS) {
      if (free[k]?.limit === 0)
        changes.push(t("trialEnd.plusOnly", { name: t(`plans.compare.rows.${k}`) }));
    }
  }

  /** What the person used, as numbers worth showing. */
  const used = me
    ? USED.flatMap((k) => {
        const n = me.features[k]?.used ?? 0;
        return n > 0 ? [{ key: k, n }] : [];
      })
    : [];

  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const keepLabel = prices.plusYearly
    ? t(ending ? "trialEnd.keepPrice" : "trialEnd.againPrice", { price: prices.plusYearly })
    : t(ending ? "trialEnd.keep" : "trialEnd.again");

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <ScreenHeader
          title={t(
            ending ? "trialEnd.titleEnding" : ended ? "trialEnd.titleEnded" : "trialEnd.titleNone",
          )}
          backLabel={t("plans.back")}
          onBack={close}
          scene="balloon"
        />

        {date && (ending || ended) ? (
          <Text variant="caption">
            {t(ending ? "trialEnd.endsOn" : "trialEnd.endedOn", { date })}
          </Text>
        ) : null}

        {(ending || ended) && used.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text variant="title" heading>
              {t("trialEnd.used")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {used.map(({ key, n }, i) => (
                <View
                  key={key}
                  accessible
                  style={{
                    flexGrow: 1,
                    flexBasis: "45%",
                    padding: 16,
                    borderRadius: radius.card,
                    backgroundColor: i === 0 ? colors.indigo : colors.surface,
                  }}
                >
                  <Text variant="display" color={i === 0 ? "white" : "ink"}>
                    {n}
                  </Text>
                  <Text variant="caption" color={i === 0 ? "white" : "muted"}>
                    {t(`trialEnd.usedOf.${key}`, { count: n })}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {ending || ended ? (
          <Card style={{ gap: 8 }}>
            <Text variant="bodyStrong" heading>
              {t(ending ? "trialEnd.changesIfFree" : "trialEnd.changesNow")}
            </Text>
            {changes.map((line) => (
              <View key={line} style={{ flexDirection: "row", gap: 10 }}>
                <View
                  style={{
                    width: 8,
                    height: 8,
                    marginTop: 8,
                    borderRadius: 4,
                    backgroundColor: colors.vermilion,
                  }}
                />
                <Text style={{ flex: 1 }}>{line}</Text>
              </View>
            ))}
            <Text variant="caption">{t("trialEnd.nothingDeleted")}</Text>
          </Card>
        ) : (
          <Text>{t("trialEnd.none")}</Text>
        )}

        {ending || ended ? (
          <>
            <Button
              label={keepLabel}
              fullWidth
              onPress={() => (renews ? close() : router.push("/plans"))}
            />
            <Button
              label={t(
                renews ? "trialEnd.cancel" : ending ? "trialEnd.goFree" : "trialEnd.stayFree",
              )}
              variant="ghost"
              fullWidth
              onPress={() => (renews ? router.push("/manage-subscription") : close())}
            />
            {ending ? (
              <Text variant="caption">
                {t(renews ? "trialEnd.willCharge" : "trialEnd.noCharge")}
              </Text>
            ) : null}
          </>
        ) : (
          <Button label={t("trialEnd.done")} variant="secondary" fullWidth onPress={close} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
