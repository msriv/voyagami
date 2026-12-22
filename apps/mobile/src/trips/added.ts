import { type ApiClient, ApiError } from "@voyagami/api-client";

import { type Destination, sameDestination } from "./destinations";
import type { SavedPlace } from "./SavedPlaces";
import type { Stop } from "./stops";
import type { Trip } from "./summary";

/** What was just added to a trip, for the note that offers to undo it on the screen after. */
export interface Added {
  tripId: string;
  /** What the note says, and what it says once it is undone. */
  message: string;
  undone: string;
  /** Takes it back. False when someone changed it in the meantime, so it stays. */
  undo: () => Promise<boolean>;
  /** When it was added. An old one is not worth showing on a screen opened later. */
  at: number;
}

let current: Added | undefined;
const listeners = new Set<() => void>();

const set = (next: Added | undefined) => {
  current = next;
  listeners.forEach((fn) => fn());
};

export const announceAdded = (added: Omit<Added, "at">) => set({ ...added, at: Date.now() });
export const dismissAdded = () => set(undefined);
export const lastAdded = () => current;
export const onAdded = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/**
 * Takes a stop that was just added off the plan, and puts it back in the saved places when it came
 * from there. A stop someone has changed since stays, and one that is gone already is fine.
 */
export async function undoStop(
  api: ApiClient,
  stop: Stop,
  from: Pick<SavedPlace, "place" | "note"> | undefined,
): Promise<boolean> {
  const params = { path: { tripId: stop.tripId } };
  const { stops } = await api.unwrap(api.GET("/v1/trips/{tripId}/stops", { params }));
  const now = stops.find((s) => s.id === stop.id);
  if (!now) return true;
  const same = (["date", "startLocal", "durationMin", "note"] as const).every(
    (k) => now[k] === stop[k],
  );
  if (!same) return false;
  // First the saved list, which keeps a place once: then trying again after a lost connection is safe.
  if (from) await api.unwrap(api.POST("/v1/trips/{tripId}/saved", { params, body: from }));
  try {
    await api.unwrap(
      api.DELETE("/v1/trips/{tripId}/stops/{stopId}", {
        params: { path: { tripId: stop.tripId, stopId: stop.id } },
      }),
    );
  } catch (e) {
    if (!(e instanceof ApiError && e.code === "not_found")) throw e;
  }
  return true;
}

/** Takes back one change of where a trip goes. What the crew changed after it stays. */
export async function undoPlaces(api: ApiClient, before: Trip, after: Trip): Promise<boolean> {
  const params = { path: { tripId: before.id } };
  const now = await api.unwrap(api.GET("/v1/trips/{tripId}", { params }));
  const has = (list: Destination[], d: Destination) => list.some((x) => sameDestination(x, d));
  const was = before.destinations;
  // Without what the change added, and with what it took off, in the order they had.
  const kept = now.destinations.filter((d) => has(was, d) || !has(after.destinations, d));
  const destinations = [
    ...was.filter((d) => has(kept, d) || !has(after.destinations, d)),
    ...kept.filter((d) => !has(was, d)),
  ];
  if (destinations.length === 0) return false; // the crew took the others off, and a trip needs one
  const clockToo = after.timeZone !== before.timeZone && now.timeZone === after.timeZone;
  await api.unwrap(
    api.PATCH("/v1/trips/{tripId}", {
      params,
      body: { destinations, ...(clockToo ? { timeZone: before.timeZone } : null) },
    }),
  );
  return true;
}
