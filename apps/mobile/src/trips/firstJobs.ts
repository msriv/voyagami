import type { ApiClient } from "@voyagami/api-client";

import { reportError } from "@/logging/remoteLog";

/**
 * Puts the first jobs on the checklist of a trip abroad, one after another so they keep their order.
 * The trip is there already, so one that fails is only reported.
 */
export async function addFirstJobs(api: ApiClient, tripId: string, titles: string[]) {
  for (const title of titles) {
    try {
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/tasks", { params: { path: { tripId } }, body: { title } }),
      );
    } catch (e) {
      return reportError("first-jobs", e);
    }
  }
}
