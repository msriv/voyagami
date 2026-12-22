import { useEffect, useState } from "react";

import { NetworkError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";

export type PlaceResult = components["schemas"]["PlaceSearchResult"];

/**
 * Searches for places by name as the person types. Too little to search for is `idle`. `offline` says
 * that `failed` was for want of a connection.
 */
export function usePlaceSearch(query: string) {
  const { api } = useAuth();
  const [found, setFound] = useState<PlaceResult[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "failed">("idle");
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setFound([]);
      setStatus("idle");
      setOffline(false);
      return;
    }
    let live = true;
    setStatus("loading");
    const show = (results: PlaceResult[], next: "done" | "failed") => {
      if (!live) return;
      setFound(results);
      setStatus(next);
      setOffline(false);
    };
    const timer = setTimeout(() => {
      api
        .unwrap(api.GET("/v1/places/search", { params: { query: { q } } }))
        .then((r) => show(r.results, "done"))
        .catch((e) => {
          show([], "failed");
          if (live) setOffline(e instanceof NetworkError);
        });
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, api]);

  return { found, status, offline };
}
