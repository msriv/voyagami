import { formatTime } from "@voyagami/locale";

import type { components } from "@voyagami/api-client";

export type Stop = components["schemas"]["Stop"];

/** Stops on one day, in plan order. The API sorts by date then order; this keeps that for a day. */
export function stopsOn(stops: Stop[], date: string): Stop[] {
  return stops.filter((s) => s.date === date).sort((a, b) => (a.order < b.order ? -1 : 1));
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** A stop's start time in the viewer's own clock style. The stored value is the stop's local time. */
export function displayTime(startLocal: string, locale: string): string {
  const m = TIME.exec(startLocal);
  if (!m) return "";
  const at = new Date(Date.UTC(2000, 0, 1, Number(m[1]), Number(m[2])));
  return formatTime(at, locale, { timeZone: "UTC" });
}

/**
 * What to send to put a stop at a place in a day, counted from 0 without the stop itself. Undefined
 * when it is there already.
 */
export function moveBody(
  stops: Stop[],
  stop: Stop,
  date: string,
  index: number,
): { beforeStopId?: string; date?: string } | undefined {
  const others = stopsOn(stops, date).filter((s) => s.id !== stop.id);
  const to = Math.max(0, Math.min(others.length, index));
  const stays = date === stop.date;
  if (stays && placeInDay(stops, stop) === to) return undefined;
  const next = others[to];
  return {
    ...(next ? { beforeStopId: next.id } : null),
    ...(next && stays ? null : { date }),
  };
}

/** A stop's place in its own day, from 0. */
export function placeInDay(stops: Stop[], stop: Stop): number {
  return stopsOn(stops, stop.date).findIndex((s) => s.id === stop.id);
}

/**
 * The list with one stop as the server saved it. An answer that names a place only by its ID must
 * not empty the card, so the place already shown stays.
 */
export function withSaved(stops: Stop[], saved: Stop): Stop[] {
  return stops.map((s) => {
    if (s.id !== saved.id) return s;
    return saved.place.name ? saved : { ...saved, place: s.place };
  });
}

/** Reads "21.03, 105.85", the way map apps copy a pin. Undefined when the text is anything else. */
export function parsePin(text: string): { lat: number; lng: number } | undefined {
  const m = /^\s*\(?(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\)?\s*$/.exec(text);
  const lat = Number(m?.[1]);
  const lng = Number(m?.[2]);
  if (!m || Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return { lat, lng };
}

/**
 * A day's stops reordered to the given IDs, shown before the server answers. The day keeps
 * its existing order keys; they are handed out again in the new sequence.
 */
export function applyOrder(stops: Stop[], date: string, ids: string[]): Stop[] {
  const keys = stopsOn(stops, date).map((s) => s.order);
  const byId = new Map(ids.map((id, i) => [id, keys[i]]));
  return stops.map((s) => {
    const order = s.date === date ? byId.get(s.id) : undefined;
    return order === undefined ? s : { ...s, order };
  });
}
