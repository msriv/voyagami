import { useCallback, useState } from "react";

import { ApiError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";

export type Recap = components["schemas"]["Recap"];
export type JournalEntry = components["schemas"]["JournalEntry"];
type Trip = components["schemas"]["Trip"];

export type RecapState =
  | { kind: "loading" }
  | {
      kind: "ready";
      recap: Recap;
      trip: Trip;
      names: Record<string, string>;
      /** What the crew shared. Private entries stay out of a page made to be shown around. */
      journal: JournalEntry[];
    }
  | { kind: "notFound" }
  | { kind: "error" };

/** Everything the recap and its player show. The journal is only for photos, so both work without it. */
export function useRecap(id: string) {
  const { api } = useAuth();
  const [state, setState] = useState<RecapState>({ kind: "loading" });
  const load = useCallback(async () => {
    try {
      const path = { params: { path: { tripId: id } } };
      const [recap, trip, { members }, journal] = await Promise.all([
        api.unwrap(api.GET("/v1/trips/{tripId}/recap", path)),
        api.unwrap(api.GET("/v1/trips/{tripId}", path)),
        api.unwrap(api.GET("/v1/trips/{tripId}/members", path)),
        api
          .unwrap(api.GET("/v1/trips/{tripId}/journal", path))
          .then((r) => r.entries.filter((e) => e.visibility === "crew"))
          .catch((): JournalEntry[] => []),
      ]);
      const names = Object.fromEntries(members.map((m) => [m.uid, m.displayName ?? ""]));
      setState({ kind: "ready", recap, trip, names, journal });
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "not_found" ? { kind: "notFound" } : { kind: "error" },
      );
    }
  }, [api, id]);
  return { state, load };
}

/** The journal entry a highlight was taken from. */
export const entryOf = (journal: JournalEntry[], h: { date: string; authorUid: string }) =>
  journal.find((e) => e.date === h.date && e.authorUid === h.authorUid);
