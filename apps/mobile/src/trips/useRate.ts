import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import type { components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { localFirst } from "@/local/localFirst";

export type RateQuote = components["schemas"]["RateQuote"];

/** The server reads its source once an hour, so asking more often than this brings nothing new. */
const refreshMs = 10 * 60_000;

/**
 * The latest rate for a pair of currencies. It refreshes while the screen is open, and the last one
 * stays on the phone for offline use. Undefined while loading or when the two are the same,
 * "none" when there is no rate to show.
 */
export function useRate(from?: string, to?: string): RateQuote | "none" | undefined {
  const { api } = useAuth();
  const [got, setGot] = useState<{ key: string; quote: RateQuote | "none" } | undefined>();
  const key = from && to && from !== to ? `rate:${from}>${to}` : undefined;

  useFocusEffect(
    useCallback(() => {
      if (!key || !from || !to) return;
      let live = true;
      const load = () =>
        void localFirst(
          key,
          () => api.unwrap(api.GET("/v1/rates", { params: { query: { from, to } } })),
          (quote) => live && setGot({ key, quote }),
        ).catch(() => live && setGot({ key, quote: "none" }));
      load();
      const timer = setInterval(load, refreshMs);
      return () => {
        live = false;
        clearInterval(timer);
      };
    }, [api, key, from, to]),
  );

  return got && got.key === key ? got.quote : undefined;
}
