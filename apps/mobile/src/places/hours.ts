import type { components } from "@voyagami/api-client";

import { isoToDate } from "@/trips/dates";

type Hours = components["schemas"]["OpeningPeriod"][];

/** Weekdays as the API names them, Sunday first like Date. */
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export const weekdayOf = (iso: string) => WEEKDAYS[isoToDate(iso).getUTCDay()];

/** Whether a place opens on any of these days. Undefined when we do not know its hours. */
export function opensOn(hours: Hours | undefined, days: string[]): boolean | undefined {
  if (!hours?.length) return undefined;
  return days.some((d) => hours.some((h) => h.day === weekdayOf(d)));
}
