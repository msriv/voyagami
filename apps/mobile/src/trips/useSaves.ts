import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/auth";
import { reportError } from "@/logging/remoteLog";

/** Which catalogue places the trip keeps for later, and a switch for each. */
export function useSaves(tripId: string) {
  const { api } = useAuth();
  /** The saved entry of each place, by place. */
  const [saves, setSaves] = useState<Record<string, string>>({});

  useEffect(() => {
    let live = true;
    api
      .unwrap(api.GET("/v1/trips/{tripId}/saved", { params: { path: { tripId } } }))
      .then(({ places }) => {
        if (!live) return;
        setSaves(Object.fromEntries(places.map((p) => [p.place.placeId ?? "", p.id])));
      })
      .catch(() => undefined); // saving one still works, and the server keeps a place once
    return () => {
      live = false;
    };
  }, [api, tripId]);

  /** Saves the place, or takes it off again. Answers whether it is saved now, undefined when it failed. */
  const toggle = useCallback(
    async (placeId: string): Promise<boolean | undefined> => {
      const savedId = saves[placeId];
      try {
        if (savedId) {
          await api.unwrap(
            api.DELETE("/v1/trips/{tripId}/saved/{savedId}", {
              params: { path: { tripId, savedId } },
            }),
          );
          setSaves((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== placeId)));
          return false;
        }
        const saved = await api.unwrap(
          api.POST("/v1/trips/{tripId}/saved", {
            params: { path: { tripId } },
            body: { place: { placeId } },
          }),
        );
        setSaves((s) => ({ ...s, [placeId]: saved.id }));
        return true;
      } catch (e) {
        reportError("save-place", e);
        return undefined;
      }
    },
    [api, saves, tripId],
  );

  return { saved: (placeId: string) => placeId in saves, toggle };
}
