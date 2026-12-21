import { createContext, useContext } from "react";

/**
 * Prices exactly as the store gives them (already in the person's currency and format). Nothing
 * here is ever typed in by us: the purchases setup (RevenueCat, VOY-188) provides them. Until it
 * does, screens say the price is shown by the store.
 */
export type PassTier = "weekend" | "week" | "long";
/** What can be bought. A Trip Pass is always for one trip. */
export type Purchase =
  | { product: "plus_monthly" | "plus_yearly" }
  | { product: `trip_pass_${PassTier}`; tripId: string };

export interface PlanPrices {
  plusMonthly?: string | undefined;
  plusYearly?: string | undefined;
  /** True when the store gives this yearly plan a free trial. */
  yearlyTrial?: boolean | undefined;
  pass?: { [tier in PassTier]?: string | undefined };
  /**
   * Opens the store's own purchase dialog. "pending" means the store is still waiting for the
   * money (cash or bank approval). Rejects when the purchase failed. Absent when purchases are
   * not set up.
   */
  buy?: (what: Purchase) => Promise<"bought" | "cancelled" | "pending">;
  /** Asks the store to give back earlier purchases. Absent when purchases are not set up. */
  restore?: () => Promise<void>;
}

const Prices = createContext<PlanPrices>({});

export const PlanPricesProvider = Prices.Provider;
export const usePlanPrices = () => useContext(Prices);
