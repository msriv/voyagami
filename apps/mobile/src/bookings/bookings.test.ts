import { bookingOf, draftOf } from "./BookingFields";
import { sameBooking } from "./same";

const flight = {
  kind: "flight" as const,
  title: "VJ 1804",
  provider: "VietJet",
  startsAt: "2026-11-19T01:10:00.000Z",
  startTimeZone: "Asia/Kolkata",
  price: { amountMinor: 5200000, currency: "INR" },
};

it("keeps a booking's own clock and what the form does not show", () => {
  const draft = draftOf(flight, "Asia/Ho_Chi_Minh");
  expect(draft).toMatchObject({ day: "2026-11-19", time: "06:40" });
  expect(bookingOf(draft, "Asia/Ho_Chi_Minh", flight)).toEqual(flight);
  expect(bookingOf({ ...draft, time: "07:00", provider: " " }, "Asia/Ho_Chi_Minh", flight)).toEqual(
    {
      kind: "flight",
      title: "VJ 1804",
      startsAt: "2026-11-19T01:30:00.000Z",
      startTimeZone: "Asia/Kolkata",
      price: flight.price,
    },
  );
});

it("spots a booking that is there already", () => {
  expect(sameBooking(flight, { ...flight, title: "BLR to HAN" })).toBe(true);
  expect(sameBooking(flight, { ...flight, startsAt: "2026-11-20T01:10:00Z" })).toBe(false);
  expect(sameBooking(flight, { ...flight, kind: "train" })).toBe(false);
  const tour = { kind: "activity" as const, title: "Food walk", startsAt: flight.startsAt };
  expect(sameBooking(tour, { ...tour, title: "Puppets" })).toBe(false);
  expect(sameBooking(tour, { kind: "activity", title: "food  Walk" })).toBe(true);
});
