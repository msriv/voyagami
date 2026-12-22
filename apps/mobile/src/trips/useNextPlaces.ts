import type { components } from "@voyagami/api-client";
import { useEffect, useMemo, useState } from "react";

import { useAuth } from "@/auth";
import { localFirst } from "@/local/localFirst";
import { useProfile } from "@/profile";

import { knownFor, sameDestination, suggestedDestinations, type Destination } from "./destinations";
import type { Gap } from "./gaps";

export type Suggestion = components["schemas"]["DestinationSuggestion"];

const NO_GAPS: Gap[] = [];

/**
 * Places to add to a trip. With some picked: what people visit on the same trip, near the stops or on
 * the way between them, and first where `gaps` says days are empty. Before that, the list in the app,
 * by the person's travel style. Without an answer, only those of the list in the countries picked.
 */
export function useNextPlaces(picked: readonly Destination[], gaps: Gap[] = NO_GAPS) {
  const { api } = useAuth();
  const { interests } = useProfile();
  const [answer, setAnswer] = useState<{ key: string; list: Suggestion[] } | undefined>();
  const key = picked.length
    ? JSON.stringify([picked.map((d) => [d.name, d.countryCode]), gaps])
    : "";

  useEffect(() => {
    if (!key) return;
    let live = true;
    const show = (list: Suggestion[]) => {
      if (live) setAnswer({ key, list });
    };
    localFirst(
      `next-places:${key}`,
      async () => {
        const body = { destinations: [...picked], gaps };
        return (await api.unwrap(api.POST("/v1/destinations/suggestions", { body }))).suggestions;
      },
      show,
    ).catch(() => show([]));
    return () => {
      live = false;
    };
    // `key` stands for `picked` and `gaps`, which can be new arrays with the same places.
  }, [key, api]);

  return useMemo(() => {
    const inApp = suggestedDestinations.map((destination): Suggestion => ({ destination }));
    if (!key) {
      const likes = (s: Suggestion) =>
        knownFor(s.destination).filter((i) => interests.includes(i)).length;
      return {
        next: inApp.sort((a, b) => likes(b) - likes(a)),
        loading: false,
        from: interests.length > 0 ? ("style" as const) : ("start" as const),
      };
    }
    const open = (s: Suggestion) => !picked.some((p) => sameDestination(p, s.destination));
    const loading = answer?.key !== key; // what goes with the places before stays until then
    const next = (answer?.list ?? []).filter(open);
    if (next.length > 0 || loading) return { next, loading, from: "guide" as const };
    const near = inApp.filter(
      (s) => open(s) && picked.some((p) => p.countryCode === s.destination.countryCode),
    );
    return { next: near, loading, from: "start" as const };
  }, [key, picked, answer, interests]);
}
