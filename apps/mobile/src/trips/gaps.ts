import { daysInRange } from "./dates";
import type { Trip } from "./summary";

interface Pin {
  lat: number;
  lng: number;
}
/** Where the plan is before and after days with nothing planned. */
export interface Gap {
  from: Pin;
  to: Pin;
}
interface PlannedStop {
  date: string;
  order: string;
  place: { lat?: number; lng?: number };
}

/** The runs of empty days in a trip's plan. None without fixed dates or before the first stop on the map. */
export function emptyDays({ start, end }: Trip["dates"], stops: readonly PlannedStop[]): Gap[] {
  if (!start || !end) return [];
  const pins = stops
    .flatMap(({ date, order, place: { lat, lng } }) =>
      lat !== undefined && lng !== undefined ? [{ date, order, pin: { lat, lng } }] : [],
    )
    .sort((a, b) => (a.date + a.order < b.date + b.order ? -1 : 1));
  const planned = new Set(stops.map((s) => s.date));
  const gaps: Gap[] = [];
  let open = false;
  for (const day of daysInRange(start, end)) {
    const empty = !planned.has(day);
    if (empty && !open) {
      const before = pins.filter((p) => p.date < day).at(-1)?.pin;
      const after = pins.find((p) => p.date > day)?.pin;
      const [from, to] = [before ?? after, after ?? before];
      if (from && to) gaps.push({ from, to });
    }
    open = empty;
  }
  return gaps;
}
