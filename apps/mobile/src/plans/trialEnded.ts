import { useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect } from "react";

import { useAuth } from "@/auth";

/** Holds the trial end the person has already been shown, so the screen opens once per trial. */
export const TRIAL_END_SEEN_KEY = "voyagami.trialEndSeen";

/** Marks this trial end as shown. */
export const markTrialEndSeen = (endedAt: string) =>
  SecureStore.setItemAsync(TRIAL_END_SEEN_KEY, endedAt).catch(() => undefined);

/**
 * Opens the trial-ended screen once, the first time the app learns that the
 * person's free trial ended without a purchase.
 */
export function useTrialEndedOnce() {
  const { api } = useAuth();
  const router = useRouter();

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const e = await api.unwrap(api.GET("/v1/me/entitlements"));
        if (!e.trialEndedAt || e.plan === "plus") return;
        const seen = await SecureStore.getItemAsync(TRIAL_END_SEEN_KEY);
        if (!live || seen === e.trialEndedAt) return;
        await markTrialEndSeen(e.trialEndedAt);
        router.push("/trial-end");
      } catch {
        // No answer means no prompt. It is tried again next time Home opens.
      }
    })();
    return () => {
      live = false;
    };
  }, [api, router]);
}
