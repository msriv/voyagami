import { useEntitlements, type Entitlements } from "@/entitlements";

export interface TripPlan {
  /** What covers the trip for the caller. `pass` only when the trip itself has a Trip Pass. */
  plan: Entitlements["plan"] | undefined;
  /** True when anything on the trip is over its Free limit (after a downgrade). Kept, readable, not changeable. */
  readOnly: boolean;
  /** Who bought the pass and its last day, when the trip has one. */
  pass: Entitlements["pass"];
}

/** The server decides; this only reflects its answer for the trip. */
export function useTripPlan(tripId: string): TripPlan {
  const e = useEntitlements(tripId);
  return {
    plan: e?.plan,
    readOnly: Object.values(e?.features ?? {}).some((f) => f.readOnly),
    pass: e?.pass,
  };
}

/** The Trip Pass that fits a trip of this many days, matching the lengths on the Plans screen. */
export function passFor(days: number): "weekend" | "week" | "long" {
  return days <= 4 ? "weekend" : days <= 10 ? "week" : "long";
}
