import type { Trip } from "@/trips/summary";

import { fitsTrip, type WaitingMail } from "./mail";

const trip = { dates: { start: "2027-02-01", end: "2027-02-05" } } as Trip;
const mail = (...starts: (string | undefined)[]): WaitingMail => ({
  id: "m",
  from: "",
  receivedAt: "2027-01-01T00:00:00Z",
  candidates: starts.map((startsAt) => ({
    booking: { kind: "flight", title: "VN 1", ...(startsAt ? { startsAt } : null) },
    confidence: 1,
  })),
});

it("puts an email with the trip its dates are on", () => {
  expect(fitsTrip(mail("2027-02-02T10:00:00Z"), trip)).toBe(true);
  expect(fitsTrip(mail("2027-01-31T10:00:00Z"), trip)).toBe(true); // flies out the evening before
  expect(fitsTrip(mail("2027-02-07T23:00:00Z"), trip)).toBe(true);
  expect(fitsTrip(mail("2027-02-08T00:00:00Z"), trip)).toBe(false);
  expect(fitsTrip(mail("2026-12-01T10:00:00Z"), trip)).toBe(false);
  expect(fitsTrip(mail("2026-12-01T10:00:00Z", "2027-02-02T10:00:00Z"), trip)).toBe(true);
  expect(fitsTrip(mail(undefined), trip)).toBe(true);
  expect(fitsTrip(mail("2026-12-01T10:00:00Z"), { ...trip, dates: undefined } as never)).toBe(true);
});
