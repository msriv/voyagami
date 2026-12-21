import type { ApiClient } from "@voyagami/api-client";
import { track } from "@/analytics/track";

export interface CatalogPlaceLike {
  id: string;
  name: string;
  lat: number;
  lng: number;
  address?: string;
  group: "see" | "eat" | "stay" | "do" | "shop" | "nightlife";
}

/**
 * Adds a catalogue place as a stop on `date`, or the trip's first day. Returns false when the trip has
 * no dates. It sends the id only: the server fills in the name and pin, and the stop keeps its photo.
 */
export async function addCatalogPlace(
  api: ApiClient,
  tripId: string,
  place: CatalogPlaceLike,
  date?: string,
  source: "search" | "picks" = "picks",
): Promise<boolean> {
  let day = date;
  if (!day) {
    const trip = await api.unwrap(api.GET("/v1/trips/{tripId}", { params: { path: { tripId } } }));
    day = trip.dates?.start;
  }
  if (!day) return false;
  await api.unwrap(
    api.POST("/v1/trips/{tripId}/stops", {
      params: { path: { tripId } },
      body: { date: day, place: { placeId: place.id } },
    }),
  );
  track("place_added", { tripId, source, placeGroup: place.group });
  return true;
}
