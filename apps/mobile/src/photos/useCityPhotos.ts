import type { components } from "@voyagami/api-client";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/auth";
import { localFirst } from "@/local/localFirst";
import { countryName } from "@/trips/destinations";

export type Photo = components["schemas"]["CatalogPlacePhoto"];
type Card = components["schemas"]["DestinationCard"];
interface Place {
  name: string;
  countryCode: string;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The photo of the first of these places that has one. A destination that is a whole country, such as
 * "Vietnam", takes a city in it. Null when there is none.
 */
export function photoFor(cards: readonly Card[], places: readonly Place[]): Photo | null {
  for (const p of places) {
    const hit =
      cards.find((c) => same(c.name, p.name) && c.countryCode === p.countryCode) ??
      (same(p.name, countryName(p.countryCode))
        ? cards.find((c) => c.countryCode === p.countryCode && c.photo)
        : undefined);
    if (hit?.photo) return hit.photo;
  }
  return null;
}

/**
 * City photos, kept on the phone so they are there at once and offline. The answer is undefined until
 * we know, then a photo or null, so a screen can hold the space without showing a drawing first.
 */
export function useCityPhotos(): (places: readonly Place[]) => Photo | null | undefined {
  const { api } = useAuth();
  const [cards, setCards] = useState<Card[] | undefined>();

  useEffect(() => {
    let live = true;
    localFirst(
      "destinations",
      async () => (await api.unwrap(api.GET("/v1/destinations"))).destinations,
      (list) => {
        if (live) setCards(list);
      },
    ).catch(() => {
      if (live) setCards([]); // screens draw a scene instead, so there is nothing to tell the person
    });
    return () => {
      live = false;
    };
  }, [api]);

  return useCallback((places) => (cards ? photoFor(cards, places) : undefined), [cards]);
}
