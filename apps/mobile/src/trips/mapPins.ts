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

/**
 * The part of the world that holds all these pins, with room around them. Needs at least one pin.
 * `least` is how many degrees it shows at the very least.
 */
export function regionFor(pins: { lat: number; lng: number }[], least = 0.012) {
  const span = (values: number[]) => {
    const low = Math.min(...values);
    const high = Math.max(...values);
    return { middle: (low + high) / 2, delta: Math.max((high - low) * 1.5, least) };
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

export type Region = ReturnType<typeof regionFor>;

/** Pins drawn as one, in the order of the plan, and the middle of them. */
export type PinGroup = { pins: Pin[]; lat: number; lng: number };

/** How many points on the screen a degree of longitude takes when a map of this size shows `region`. */
export function scaleOf(region: Region, size: { width: number; height: number }): number {
  // The map keeps its shape, so the tighter side decides.
  return Math.min(
    size.width / region.longitudeDelta,
    (size.height * Math.cos((region.latitude * Math.PI) / 180)) / region.latitudeDelta,
  );
}

/** The scale of a map at a zoom level: level 0 shows the world 256 points wide. */
export function scaleAtZoom(zoom: number): number {
  return (256 * 2 ** zoom) / 360;
}

/** Joins the pins that would be less than `gap` points apart on a map at this scale. */
export function joinPins(pins: Pin[], scale: number, gap: number): PinGroup[] {
  const groups: PinGroup[] = pins.map((p) => ({ pins: [p], lat: p.lat, lng: p.lng }));
  const near = (a: PinGroup, b: PinGroup) =>
    Math.hypot(a.lng - b.lng, (a.lat - b.lat) / Math.cos((a.lat * Math.PI) / 180)) * scale < gap;
  // A joined pin moves to the middle, where it can meet another one, so this looks again after each.
  for (let i = 0; i < groups.length; i++) {
    const a = groups[i] as PinGroup;
    const j = groups.findIndex((b, at) => at > i && near(a, b));
    if (j < 0) continue;
    const [b] = groups.splice(j, 1) as [PinGroup];
    const both = [...a.pins, ...b.pins].sort((x, y) => x.number - y.number);
    const middle = (of: "lat" | "lng") => both.reduce((sum, p) => sum + p[of], 0) / both.length;
    groups[i] = { pins: both, lat: middle("lat"), lng: middle("lng") };
    i = -1;
  }
  return groups;
}
