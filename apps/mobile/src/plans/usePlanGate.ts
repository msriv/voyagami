import { useEntitlement, type Entitlement, type PlanFeature } from "@/entitlements";

import { usePaywall } from "./Paywall";

/**
 * For a feature that a plan opens. `allowed` says whether to show it. For a button everyone sees,
 * `run(action)` does the action, or opens the paywall when the plan does not include it.
 *
 * While the answer is unknown `run` goes ahead, because the server refuses on its own and that
 * opens the paywall too. A feature with no server call must look at `allowed`.
 */
export function usePlanGate(
  feature: PlanFeature,
  tripId?: string,
): Entitlement & { run: (action: () => void) => void } {
  const answer = useEntitlement(feature, tripId);
  const { show } = usePaywall();
  return {
    ...answer,
    run: (action) => (answer.loaded && !answer.allowed ? show(feature) : action()),
  };
}
