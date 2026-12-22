import type { ApiClient } from "@voyagami/api-client";

import { localFirst } from "@/local/localFirst";

import type { Stop } from "./stops";
import type { Trip } from "./summary";

/** A trip and its stops: what the phone has at once, then the server's answer. */
export function loadPlan(
  api: ApiClient,
  tripId: string,
  onData: (plan: { trip: Trip; stops: Stop[] }, fromCache: boolean) => void,
): Promise<void> {
  const params = { path: { tripId } };
  return localFirst(
    `stops:${tripId}`,
    async () => {
      const [trip, { stops }] = await Promise.all([
        api.unwrap(api.GET("/v1/trips/{tripId}", { params })),
        api.unwrap(api.GET("/v1/trips/{tripId}/stops", { params })),
      ]);
      return { trip, stops };
    },
    onData,
  );
}
