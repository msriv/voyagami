import { stopsOn, type Stop } from "./stops";

export type Pin = {
  id: string;
  number: number;
  name: string;
  lat: number;
  lng: number;
  date: string;
  startLocal?: string;
  note?: string;
  photo?: Stop["place"]["photo"];
};

/** The API stores 0,0 for "no pin". */
export function hasPin(s: Stop): boolean {
  const { lat, lng } = s.place;
  return typeof lat === "number" && typeof lng === "number" && !(lat === 0 && lng === 0);
}

/**
 * Pins for the map, numbered 1, 2, 3 through all of `dates` in turn, so one day starts at 1 and a
 * whole trip never has the same number twice. Stops without a pin are skipped but still count
 * toward the number, so the map matches the plan.
 */
export function mapPins(stops: Stop[], dates: string[]): Pin[] {
  return dates
    .flatMap((date) => stopsOn(stops, date))
    .flatMap((s, i) =>
      hasPin(s)
        ? [
            {
              id: s.id,
              number: i + 1,
              name: s.place.name ?? "",
              lat: s.place.lat as number,
              lng: s.place.lng as number,
              date: s.date,
              ...(s.startLocal ? { startLocal: s.startLocal } : null),
              ...(s.note ? { note: s.note } : null),
              ...(s.place.photo ? { photo: s.place.photo } : null),
            },
          ]
        : [],
    );
}

/** The days that have at least one stop, in order. */
export function daysWithStops(stops: Stop[]): string[] {
  return [...new Set(stops.map((s) => s.date))].sort();
}

/** The link that opens directions to a pin in the phone's own maps app. */
export function directionsUrl(os: string, lat: number, lng: number, name: string): string {
  const q = `${lat},${lng}`;
  if (os === "ios") return `https://maps.apple.com/?daddr=${q}&q=${encodeURIComponent(name)}`;
  if (os === "android") return `geo:0,0?q=${q}(${encodeURIComponent(name)})`;
  return `https://www.google.com/maps/dir/?api=1&destination=${q}`;
}

/** The part of the world that holds all these pins, with room around them. Needs at least one pin. */
export function regionFor(pins: { lat: number; lng: number }[]) {
  const span = (values: number[]) => {
    const low = Math.min(...values);
    const high = Math.max(...values);
    return { middle: (low + high) / 2, delta: Math.max((high - low) * 1.5, 0.012) };
  };
  const lat = span(pins.map((p) => p.lat));
  const lng = span(pins.map((p) => p.lng));
  return {
    latitude: lat.middle,
    longitude: lng.middle,
    latitudeDelta: lat.delta,
    longitudeDelta: lng.delta,
  };
}
