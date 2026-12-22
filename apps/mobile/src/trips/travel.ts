import { hasPin } from "./mapPins";
import type { Stop } from "./stops";

// Straight-line guesses, because no map service is asked. Streets are longer than the straight line.
const STREETS = 1.3;
const WALK_KM_PER_HOUR = 4.5;
/** The same speed the API's best order uses, so both say the same minutes. */
const CITY_KM_PER_HOUR = 20;
/** Past this most people take a ride. */
const WALK_METERS = 2000;

export interface Leg {
  meters: number;
  minutes: number;
  walk: boolean;
}

const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** Metres in a straight line. */
function straight(a: Stop, b: Stop): number {
  const [aLat, bLat] = [rad(a.place.lat ?? 0), rad(b.place.lat ?? 0)];
  const h =
    Math.sin((bLat - aLat) / 2) ** 2 +
    Math.cos(aLat) *
      Math.cos(bLat) *
      Math.sin(rad((b.place.lng ?? 0) - (a.place.lng ?? 0)) / 2) ** 2;
  return 2 * 6_371_009 * Math.asin(Math.sqrt(h));
}

/** The way from one stop to the next. Undefined when either has no pin. */
export function legBetween(a: Stop, b: Stop): Leg | undefined {
  if (!hasPin(a) || !hasPin(b)) return undefined;
  const meters = straight(a, b) * STREETS;
  const walk = meters <= WALK_METERS;
  const minutes = (meters / 1000 / (walk ? WALK_KM_PER_HOUR : CITY_KM_PER_HOUR)) * 60;
  return { meters, minutes: Math.max(1, Math.round(minutes)), walk };
}

/** How far a day goes in all, and whether most of it is on foot. Undefined when no two stops have pins. */
export function dayTravel(day: Stop[]): { meters: number; mostlyWalking: boolean } | undefined {
  const legs = day.slice(1).flatMap((s, i) => legBetween(day[i] as Stop, s) ?? []);
  if (legs.length === 0) return undefined;
  return {
    meters: legs.reduce((sum, l) => sum + l.meters, 0),
    mostlyWalking: legs.filter((l) => l.walk).length > legs.length / 2,
  };
}

/**
 * Minutes the best order would save, worked out on the phone so the button can say it before anyone
 * asks. It follows the API: a stop with a start time stays in its place.
 *
 * shortcut: days with more than 7 stops to move, or a stop without a pin, get no number. Ask the API
 * when long days are common.
 */
export function savedMinutes(day: Stop[]): number | undefined {
  const free = day.flatMap((s, i) => (s.startLocal ? [] : [i]));
  if (free.length < 2 || free.length > 7 || !day.every(hasPin)) return undefined;
  const between = day.map((a) => day.map((b) => straight(a, b)));
  let best = Infinity;
  const order = day.map((_, i) => i);
  const left = new Set(free);
  const walk = (at: number, sum: number) => {
    if (sum >= best) return;
    if (at === day.length) {
      best = sum;
      return;
    }
    for (const i of day[at]?.startLocal ? [at] : [...left]) {
      order[at] = i;
      left.delete(i);
      walk(at + 1, at === 0 ? 0 : sum + (between[order[at - 1] as number]?.[i] ?? 0));
      if (!day[at]?.startLocal) left.add(i);
    }
  };
  walk(0, 0);
  const now = day.slice(1).reduce((sum, _, i) => sum + (between[i]?.[i + 1] ?? 0), 0);
  return Math.round(((now - best) / 1000 / CITY_KM_PER_HOUR) * 60);
}
