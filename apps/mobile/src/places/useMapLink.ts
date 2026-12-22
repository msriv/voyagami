import { NetworkError } from "@voyagami/api-client";
import { useEffect, useState } from "react";

import { useAuth } from "@/auth";

import type { PlaceResult } from "./usePlaceSearch";

/** The link in some pasted text. Map apps share the place's name and the link together. */
export const linkIn = (text: string): string | undefined => /https?:\/\/\S+/i.exec(text)?.[0];

/** Reads the place out of a map link as soon as one is there. Without a link it is `idle`. */
export function useMapLink(link: string | undefined, onPlace: (place: PlaceResult) => void) {
  const { api } = useAuth();
  const [status, setStatus] = useState<"idle" | "loading" | "none" | "offline">("idle");

  useEffect(() => {
    if (!link) {
      setStatus("idle");
      return;
    }
    let live = true;
    setStatus("loading");
    // Wait a moment, in case the link is being typed.
    const timer = setTimeout(() => {
      api
        .unwrap(api.POST("/v1/places/resolve", { body: { url: link } }))
        .then((place) => {
          if (live) onPlace(place);
        })
        .catch((e) => {
          if (live) setStatus(e instanceof NetworkError ? "offline" : "none");
        });
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // `onPlace` is left out: only a new link is read.
  }, [api, link]);

  return status;
}
