import { useEffect, useState } from "react";

import { NetworkError, type ApiClient, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";

export type PlaceResult = components["schemas"]["PlaceSearchResult"];
export type DestinationMatch = components["schemas"]["DestinationMatch"];

/** Searches for places by name as the person types. */
export const usePlaceSearch = (query: string) => useSearch(query, findPlaces);

/** Searches for cities, regions, islands and countries a trip can go to, as the person types. */
export const useDestinationSearch = (query: string) => useSearch(query, findDestinations);

const findPlaces = async (api: ApiClient, q: string) =>
  (await api.unwrap(api.GET("/v1/places/search", { params: { query: { q } } }))).results;

const findDestinations = async (api: ApiClient, q: string) =>
  (await api.unwrap(api.GET("/v1/destinations/search", { params: { query: { q } } }))).destinations;

/**
 * Too little to search for is `idle`. `offline` says that `failed` was for want of a connection.
 * `find` must be the same function on every render.
 */
function useSearch<T>(query: string, find: (api: ApiClient, q: string) => Promise<T[]>) {
  const { api } = useAuth();
  const [found, setFound] = useState<T[]>([]);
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
    const show = (results: T[], next: "done" | "failed") => {
      if (!live) return;
      setFound(results);
      setStatus(next);
      setOffline(false);
    };
    const timer = setTimeout(() => {
      find(api, q)
        .then((r) => show(r, "done"))
        .catch((e) => {
          show([], "failed");
          if (live) setOffline(e instanceof NetworkError);
        });
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, api, find]);

  return { found, status, offline };
}
