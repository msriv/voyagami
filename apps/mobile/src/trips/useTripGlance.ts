import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { useAuth } from "@/auth";
import { useProfile } from "@/profile";

import { loadPlan } from "./plan";
import type { Trip } from "./summary";

export interface TripGlance {
  travellers?: number;
  /** Days of the trip with at least one stop. */
  planned?: number;
  /** Open jobs on the checklist that are mine. */
  todos?: number;
}

/** What the next trip's card says beyond its name and dates. Fails quietly: the card works without it. */
export function useTripGlance(trip: Trip | undefined): TripGlance {
  const { api } = useAuth();
  const { userId } = useProfile();
  const [glance, setGlance] = useState<TripGlance & { id?: string }>({});
  const id = trip?.id;
  const { start, end } = trip?.dates ?? {};

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      let live = true;
      const put = (part: TripGlance) => {
        if (live) setGlance((g) => ({ ...(g.id === id ? g : null), id, ...part }));
      };
      api
        .unwrap(api.GET("/v1/trips/{tripId}/members", { params: { path: { tripId: id } } }))
        .then((r) => put({ travellers: r.members.filter((m) => m.status === "active").length }))
        .catch(() => undefined);
      loadPlan(api, id, ({ stops }) => {
        if (!start || !end) return;
        const days = new Set(stops.map((s) => s.date).filter((d) => d >= start && d <= end));
        put({ planned: days.size });
      }).catch(() => undefined);
      api
        .unwrap(api.GET("/v1/trips/{tripId}/tasks", { params: { path: { tripId: id } } }))
        .then((r) =>
          put({
            todos: r.tasks.filter((x) => userId && !x.done && x.assigneeUid === userId).length,
          }),
        )
        .catch(() => undefined);
      return () => {
        live = false;
      };
    }, [api, id, start, end, userId]),
  );

  return glance.id === id ? glance : {};
}
