import { useRouter } from "expo-router";
import type { TFunction } from "i18next";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { CompareTable } from "@/plans/CompareTable";
import { usePlanPrices, type PassTier, type Purchase } from "@/plans/prices";
import { passFor } from "@/plans/useTripPlan";
import { useTheme } from "@/theme";
import { daysBetween } from "@/trips/dates";
import { partitionTrips, todayIso, type Trip } from "@/trips/summary";
import { Button, Card, IconButton, Text } from "@/ui";
import { Icon } from "@/ui/icons";

type Plan = "free" | "plus" | "pass";
type Entitlements = components["schemas"]["Entitlements"];

/** Has a subscription in the store, or a trial that turns into one. */
const paying = ({ subscription: s }: Entitlements) =>
  s !== undefined && (s.state === "subscribed" || s.willRenew);

const tripDays = ({ dates: { start, end, flexible } }: Trip) =>
  start && end ? daysBetween(start, end) : (flexible?.days ?? 0);

/** The store tells our server about a purchase, which takes a few seconds. Asks until `done`, about 20 seconds. */
async function serverSays(load: () => Promise<Entitlements>, done: (e: Entitlements) => boolean) {
  for (let i = 0; i < 10; i++) {
    if (i > 0) await new Promise((next) => setTimeout(next, 2000));
    const e = await load().catch(() => undefined);
    if (e && done(e)) return e;
  }
  return undefined;
}

const FREE = ["trips", "places", "bestOrder", "currencies"] as const;
const PLUS = ["offlineMaps", "bestOrder", "currencies", "import", "trips", "recap"] as const;
const TIERS = ["weekend", "week", "long"] as const;

const priceLabel = (t: TFunction, name: string, price: string, note?: string) =>
  note ? t("plans.tierLine", { name, days: note, price }) : t("plans.priceLine", { name, price });

/** A main way to get Plus: big price in its own card. `best` fills it with colour. */
function PlusOption(p: { name: string; price: string; note?: string; best?: boolean }) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const ink = p.best ? "white" : "ink";
  return (
    <View
      accessible
      accessibilityLabel={priceLabel(t, p.name, p.price, p.note)}
      style={{
        borderRadius: radius.card,
        borderWidth: 2,
        borderColor: colors.indigo,
        backgroundColor: p.best ? colors.indigo : colors.white,
        padding: 16,
        gap: 4,
      }}
    >
      <Text variant="bodyStrong" color={ink}>
        {p.name}
      </Text>
      <Text variant="title" color={ink}>
        {p.price}
      </Text>
      {p.note ? (
        <Text variant="bodyStrong" color={p.best ? "gold" : "ink"}>
          {p.note}
        </Text>
      ) : null}
    </View>
  );
}

/** Plus yearly and monthly first, Trip Passes smaller below, then Free, with the current plan marked. Prices come from the store. */
export default function PlansScreen() {
  const { t } = useTranslation();
  const { colors, fontFamily, hitArea } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const prices = usePlanPrices();
  const [plan, setPlan] = useState<Plan | undefined>();
  const [subscribed, setSubscribed] = useState(false);
  const [buying, setBuying] = useState<Purchase["product"] | undefined>();
  const [passTier, setPassTier] = useState<PassTier | undefined>();
  const [trips, setTrips] = useState<Trip[] | undefined>();
  const [notice, setNotice] = useState<string | undefined>();

  useEffect(() => {
    api
      .unwrap(api.GET("/v1/me/entitlements"))
      .then((e) => {
        setPlan(e.plan);
        setSubscribed(paying(e));
      })
      .catch(() => setPlan(undefined));
  }, [api]);

  const choosePass = (tier: PassTier) => {
    setNotice(undefined);
    setPassTier(tier === passTier ? undefined : tier);
    api
      .unwrap(api.GET("/v1/trips"))
      .then((r) => setTrips(partitionTrips(r.trips, todayIso()).upcoming))
      .catch(() => setNotice(t("plans.tripsFailed")));
  };

  const buy = async (what: Purchase) => {
    if (!prices.buy) return;
    const tripId = "tripId" in what ? what.tripId : undefined;
    const load = () =>
      tripId
        ? api.unwrap(api.GET("/v1/trips/{tripId}/entitlements", { params: { path: { tripId } } }))
        : api.unwrap(api.GET("/v1/me/entitlements"));
    setNotice(undefined);
    setBuying(what.product);
    try {
      // Nobody pays for a trip that a pass or a crew member's Plus already covers.
      if (tripId && (await load()).plan !== "free") return setNotice(t("plans.tripCovered"));
      const result = await prices.buy(what);
      if (result === "cancelled") return;
      if (result === "pending") return setNotice(t("plans.pending"));
      setNotice(t("plans.unlocking"));
      const now = await serverSays(load, (e) => (tripId ? Boolean(e.pass) : e.plan === "plus"));
      if (now && !tripId) {
        setPlan(now.plan);
        setSubscribed(paying(now));
      }
      if (now) setPassTier(undefined);
      setNotice(t(!now ? "plans.unlockSlow" : tripId ? "plans.passOn" : "plans.plusOn"));
    } catch {
      setNotice(t("plans.buyFailed"));
    } finally {
      setBuying(undefined);
    }
  };
  // Changing a running subscription is done in the store, so nobody pays for two at once.
  const buyPlus = (product: "plus_yearly" | "plus_monthly", cost: string | undefined) =>
    prices.buy && cost && !subscribed ? (
      <Button
        label={t(product === "plus_yearly" ? "plans.buyYearly" : "plans.buyMonthly")}
        variant={product === "plus_yearly" ? "primary" : "secondary"}
        fullWidth
        loading={buying === product}
        disabled={buying !== undefined}
        onPress={() => void buy({ product })}
      />
    ) : null;

  const price = (p: string | undefined) => p ?? t("plans.priceInStore");
  const restore = () =>
    prices.restore
      ? void prices
          .restore()
          .then(() => setNotice(t("plans.restored")))
          .catch(() => setNotice(t("plans.restoreFailed")))
      : setNotice(t("plans.restoreUnavailable"));

  const current = (p: Plan) =>
    plan === p ? (
      <Text variant="caption" color="indigo" style={{ fontWeight: "800" }}>
        {t("plans.yourPlan")}
      </Text>
    ) : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <IconButton
            accessibilityLabel={t("plans.back")}
            variant="secondary"
            onPress={() => router.back()}
          >
            <Icon name="back" color={colors.ink} />
          </IconButton>
          <Text variant="title" heading style={{ flex: 1 }}>
            {t("plans.title")}
          </Text>
        </View>

        <View style={{ gap: 10 }}>
          {current("plus")}
          <Text variant="bodyStrong" heading>
            {t("plans.plus")}
          </Text>
          <PlusOption
            best
            name={t("plans.plusYearly")}
            price={price(prices.plusYearly)}
            // Once the store answers, promise a trial only if it gives one.
            {...(prices.buy && !prices.yearlyTrial ? {} : { note: t("plans.trial") })}
          />
          {buyPlus("plus_yearly", prices.plusYearly)}
          <PlusOption name={t("plans.plusMonthly")} price={price(prices.plusMonthly)} />
          {buyPlus("plus_monthly", prices.plusMonthly)}
        </View>

        <Card style={{ gap: 6 }}>
          {PLUS.map((k) => (
            <Text key={k}>{t(`plans.plusFeatures.${k}`)}</Text>
          ))}
          <Text variant="caption">{t("plans.crewNote")}</Text>
        </Card>

        <View style={{ gap: 6, paddingHorizontal: 16 }}>
          {current("pass")}
          <Text variant="caption" heading style={{ fontFamily: fontFamily.bodyBold }}>
            {t("plans.pass")}
          </Text>
          <Text variant="caption">{t("plans.passNote")}</Text>
          {TIERS.map((k) => {
            const name = t(`plans.tiers.${k}`);
            const days = t(`plans.tierDays.${k}`);
            const cost = price(prices.pass?.[k]);
            const label = priceLabel(t, name, cost, days);
            const row = { flexDirection: "row", justifyContent: "space-between", gap: 12 } as const;
            const line = (
              <>
                <Text variant="caption" style={{ flex: 1 }}>
                  {`${name}, ${days}`}
                </Text>
                <Text variant="caption" style={{ flexShrink: 1 }}>
                  {cost}
                </Text>
              </>
            );
            if (!prices.buy || !prices.pass?.[k]) {
              return (
                <View key={k} accessible accessibilityLabel={label} style={row}>
                  {line}
                </View>
              );
            }
            const open = passTier === k;
            const fits = trips?.filter((trip) => {
              const n = tripDays(trip);
              return n > 0 && passFor(n) === k;
            });
            return (
              <View key={k} style={{ gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ expanded: open, disabled: buying !== undefined }}
                  disabled={buying !== undefined}
                  onPress={() => choosePass(k)}
                  style={{ ...row, minHeight: hitArea.min, alignItems: "center" }}
                >
                  {line}
                  <Icon name={open ? "up" : "down"} size={16} color={colors.muted} />
                </Pressable>
                {open && fits ? (
                  <Text variant="caption">
                    {t(fits.length > 0 ? "plans.pickTrip" : "plans.noTripFits")}
                  </Text>
                ) : null}
                {open
                  ? fits?.map((trip) => (
                      <Button
                        key={trip.id}
                        label={trip.title}
                        accessibilityLabel={t("plans.buyPass", { name, trip: trip.title, cost })}
                        variant="secondary"
                        disabled={buying !== undefined}
                        onPress={() => void buy({ product: `trip_pass_${k}`, tripId: trip.id })}
                      />
                    ))
                  : null}
              </View>
            );
          })}
          <Text variant="caption">{t("plans.passCredit")}</Text>
        </View>

        <Card style={{ gap: 6 }}>
          {current("free")}
          <Text variant="bodyStrong" heading>
            {t("plans.free")}
          </Text>
          <Text variant="caption">{t("plans.freeNote")}</Text>
          {FREE.map((k) => (
            <Text key={k}>{t(`plans.freeFeatures.${k}`)}</Text>
          ))}
        </Card>

        <CompareTable />

        <Text variant="caption">{t("plans.alwaysFree")}</Text>
        <Button label={t("plans.restore")} variant="ghost" onPress={restore} />
        <Button
          label={t("manageSub.title")}
          variant="ghost"
          onPress={() => router.push("/manage-subscription")}
        />
      </ScrollView>
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={{ padding: 16 }}>
          {notice}
        </Text>
      ) : null}
    </SafeAreaView>
  );
}
