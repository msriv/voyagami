import type { components } from "@voyagami/api-client";

import { isoToDate } from "@/trips/dates";
import type { Trip } from "@/trips/summary";

export type Mailbox = components["schemas"]["BookingMailbox"];
export type WaitingMail = components["schemas"]["BookingMail"];

const DAY = 86_400_000;

/** True when a forwarded email could be for this trip: a booking in it starts on the trip or a day or two around it, or nothing says otherwise. */
export function fitsTrip(mail: WaitingMail, trip: Trip | undefined): boolean {
  const { start, end } = trip?.dates ?? {};
  const starts = mail.candidates.flatMap((c) =>
    c.booking.startsAt ? [Date.parse(c.booking.startsAt)] : [],
  );
  if (!start || !end || starts.length === 0) return true;
  const from = isoToDate(start).getTime() - 2 * DAY;
  const to = isoToDate(end).getTime() + 3 * DAY;
  return starts.some((at) => at >= from && at < to);
}
