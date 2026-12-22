import { useEffect, useState } from "react";

import { useAuth } from "@/auth";
import { localFirst } from "@/local/localFirst";

import { hasPin } from "./mapPins";
import type { Stop } from "./stops";

/**
 * How warm it usually is around the first of these stops that has a pin, in Celsius, for the month
 * that stop is in. Not a forecast. Undefined while loading and when nobody knows.
 */
export function useUsualTemperature(stops: Stop[]): number | undefined {
  const { api } = useAuth();
  const [got, setGot] = useState<{ key: string; averageC: number[] } | undefined>();
  const stop = stops.find(hasPin);
  // The server answers for an area about this size, so it never needs the exact pin.
  const near = (degrees: number) => Math.round(degrees * 2) / 2;
  const lat = stop ? near(stop.place.lat ?? 0) : undefined;
  const lng = stop ? near(stop.place.lng ?? 0) : undefined;
  const key = `climate:${lat},${lng}`;

  useEffect(() => {
    if (lat === undefined || lng === undefined) return;
    let live = true;
    void localFirst(
      key,
      () => api.unwrap(api.GET("/v1/climate", { params: { query: { lat, lng } } })),
      ({ averageC }) => live && setGot({ key, averageC }),
    ).catch(() => undefined); // the plan reads fine without it
    return () => {
      live = false;
    };
  }, [api, key, lat, lng]);

  return stop && got?.key === key ? got.averageC[Number(stop.date.slice(5, 7)) - 1] : undefined;
}
