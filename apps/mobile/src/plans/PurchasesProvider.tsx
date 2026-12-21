import Constants, { ExecutionEnvironment } from "expo-constants";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Purchases, { PURCHASES_ERROR_CODE, type PurchasesPackage } from "react-native-purchases";

import { useProfile } from "@/profile";
import { reporter } from "@/logging/remoteLog";

import { PlanPricesProvider, type PlanPrices } from "./prices";

/**
 * The RevenueCat key for this build, or "" when purchases must stay off. RevenueCat closes a
 * release build that holds a Test Store key (`test_`), on purpose. An installed build can get
 * such a key through EAS Update, so the check is made here and not in the build settings.
 */
export function purchasesKey(): string {
  const key = process.env.EXPO_PUBLIC_REVENUECAT_API_KEY ?? "";
  const testable = __DEV__ || Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
  return key.startsWith("test_") && !testable ? "" : key;
}

type Packages = Record<string, PurchasesPackage>;

async function loadPackages(apiKey: string, appUserID: string): Promise<Packages> {
  // The webhook finds the account by this ID, so nothing is ever bought without it.
  if (await Purchases.isConfigured()) await Purchases.logIn(appUserID);
  else Purchases.configure({ apiKey, appUserID });
  const { current } = await Purchases.getOfferings();
  // Google Play adds the base plan to a subscription's ID ("plus_yearly:yearly").
  return Object.fromEntries(
    (current?.availablePackages ?? []).map((p) => [p.product.identifier.split(":")[0], p]),
  );
}

/** Connects the plans screens to the store through RevenueCat (VOY-188). Without a key it does nothing. */
export function PurchasesProvider({ children }: { children: ReactNode }) {
  const { userId } = useProfile();
  const [packages, setPackages] = useState<Packages>({});

  useEffect(() => {
    const key = purchasesKey();
    if (!key || !userId) return;
    let live = true;
    loadPackages(key, userId)
      .then((p) => live && setPackages(p))
      .catch((e: unknown) => reporter.log("warn", `purchases unavailable: ${String(e)}`));
    return () => {
      live = false;
      setPackages({});
    };
  }, [userId]);

  const value = useMemo<PlanPrices>(() => {
    if (Object.keys(packages).length === 0) return {};
    const price = (id: string) => packages[id]?.product.priceString;
    return {
      plusMonthly: price("plus_monthly"),
      plusYearly: price("plus_yearly"),
      yearlyTrial: packages.plus_yearly?.product.introPrice?.price === 0,
      pass: {
        weekend: price("trip_pass_weekend"),
        week: price("trip_pass_week"),
        long: price("trip_pass_long"),
      },
      buy: async (what) => {
        const pkg = packages[what.product];
        if (!pkg) throw new Error(`not on sale: ${what.product}`);
        // The webhook reads the trip from this attribute, so it is set before the purchase.
        if ("tripId" in what) await Purchases.setAttributes({ tripId: what.tripId });
        try {
          await Purchases.purchasePackage(pkg);
          return "bought";
        } catch (e) {
          const { code } = e as { code?: string };
          if (code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return "cancelled";
          if (code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) return "pending";
          throw e;
        }
      },
      restore: async () => {
        await Purchases.restorePurchases();
      },
    };
  }, [packages]);

  return <PlanPricesProvider value={value}>{children}</PlanPricesProvider>;
}
