import type { components } from "@voyagami/api-client";
import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/auth";
import { localFirst } from "@/local/localFirst";

import { sameDestination, suggestedDestinations, type Destination } from "./destinations";

export type Suggestion = components["schemas"]["DestinationSuggestion"];

const SHOWN = 15;
const keyOf = (d: Destination) => `${d.countryCode}:${d.name}`;

/** The best of every list in turn, once each, without what is picked already. */
export function mixed(lists: readonly Suggestion[][], picked: readonly Destination[]) {
  const out: Suggestion[] = [];
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) {
    for (const s of lists.flatMap((l) => l[i] ?? [])) {
      const has = (d: Destination) => sameDestination(d, s.destination);
      if (!picked.some(has) && !out.some((o) => has(o.destination))) out.push(s);
    }
  }
  return out.slice(0, SHOWN);
}

/**
 * Places people visit on the same trip as the ones picked. Before anything is picked, and without an
 * answer, they come from the list in the app; then only those in the countries picked.
 */
export function useNextPlaces(picked: readonly Destination[]) {
  const { api } = useAuth();
  const asked = useRef(new Set<string>());
  const [known, setKnown] = useState<Record<string, Suggestion[]>>({});

  useEffect(() => {
    for (const d of picked) {
      const key = keyOf(d);
      if (asked.current.has(key)) continue;
      asked.current.add(key);
      const show = (list: Suggestion[]) => setKnown((k) => ({ ...k, [key]: list }));
      localFirst(
        `next-places:${key}`,
        async () => {
          const { name, countryCode, lat, lng } = d;
          const at = lat !== undefined && lng !== undefined ? { lat, lng } : {}; // a country has none
          const query = { name, countryCode, ...at };
          return (await api.unwrap(api.GET("/v1/destinations/suggestions", { params: { query } })))
            .suggestions;
        },
        show,
      ).catch(() => {
        asked.current.delete(key); // asked again when the picks change
        show([]);
      });
    }
  }, [picked, api]);

  const inApp = suggestedDestinations
    .filter((d) => picked.length === 0 || picked.some((p) => p.countryCode === d.countryCode))
    .map((destination): Suggestion => ({ destination }));
  if (picked.length === 0) return { next: inApp, loading: false, fromGuide: false };
  const next = mixed(
    picked.map((d) => known[keyOf(d)] ?? []),
    picked,
  );
  const loading = picked.some((d) => !known[keyOf(d)]);
  return next.length > 0 || loading
    ? { next, loading, fromGuide: true }
    : { next: mixed([inApp], picked), loading, fromGuide: false };
}
