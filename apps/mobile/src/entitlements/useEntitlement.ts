import type { components } from "@voyagami/api-client";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { useAuth } from "@/auth";
import { localFirst } from "@/local/localFirst";

export type Entitlements = components["schemas"]["Entitlements"];
/** Every feature a plan can limit. The list lives in api/openapi.yaml. */
export type PlanFeature = components["schemas"]["PlanFeature"];

export interface Entitlement {
  /** False until the server has answered; the app only reflects the server's answer. */
  loaded: boolean;
  allowed: boolean;
  /** The cap, -1 for unlimited, 0 when a flag feature is closed. */
  limit: number;
  used: number;
  /** True when Plus would open it. */
  needsPlus: boolean;
}

const unknown: Entitlement = { loaded: false, allowed: false, limit: 0, used: 0, needsPlus: false };

/**
 * What the server says about every plan feature, for the person or (with a trip id) for a trip, so
 * a Trip Pass or a crew member's Plus counts. Asks again on every return to the screen, so a new
 * plan shows. The last answer is kept on the phone, so an open feature stays open offline.
 */
export function useEntitlements(tripId?: string): Entitlements | undefined {
  const { api, status } = useAuth();
  const [answer, setAnswer] = useState<Entitlements | undefined>();

  useFocusEffect(
    useCallback(() => {
      if (status !== "signedIn") return;
      let live = true;
      localFirst(
        `entitlements:${tripId ?? "me"}`,
        () =>
          tripId
            ? api.unwrap(
                api.GET("/v1/trips/{tripId}/entitlements", { params: { path: { tripId } } }),
              )
            : api.unwrap(api.GET("/v1/me/entitlements")),
        (e) => live && setAnswer(e),
      ).catch(() => live && setAnswer(undefined));
      return () => {
        live = false;
      };
    }, [api, status, tripId]),
  );

  return answer;
}

/** What the server says about one feature. Until it has answered, nothing is allowed. */
export function useEntitlement(feature: PlanFeature, tripId?: string): Entitlement {
  const decision = useEntitlements(tripId)?.features[feature];
  return decision ? { loaded: true, ...decision } : unknown;
}
