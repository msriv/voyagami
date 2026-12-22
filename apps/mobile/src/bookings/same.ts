import type { components } from "@voyagami/api-client";

type Booking = Pick<
  components["schemas"]["BookingCreate"],
  "kind" | "title" | "provider" | "startsAt"
>;

const plain = (s: string | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, "");

/** True when two bookings look like the same one: of a kind, starting together, or named alike with no other start. */
export function sameBooking(a: Booking, b: Booking): boolean {
  if (a.kind !== b.kind) return false;
  if (a.startsAt && b.startsAt) {
    return (
      Date.parse(a.startsAt) === Date.parse(b.startsAt) &&
      // Two activities can start together. A person takes one flight at a time.
      (a.kind !== "activity" || plain(a.title) === plain(b.title))
    );
  }
  return plain(a.title) === plain(b.title);
}
