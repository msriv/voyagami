import type { Stop } from "./stops";
import { dayTravel, farApart, legBetween, savedMinutes } from "./travel";

const stop = (id: string, lat: number, lng: number, startLocal?: string) =>
  ({ id, place: { name: id, lat, lng }, ...(startLocal ? { startLocal } : null) }) as Stop;

// 0.01 degrees of latitude is 1.11 km.
const a = stop("a", 21, 105);
const b = stop("b", 21.01, 105);
const c = stop("c", 21.1, 105);

describe("travel between stops", () => {
  it("walks short ways and rides long ones", () => {
    expect(legBetween(a, b)).toMatchObject({ walk: true, minutes: 19 });
    expect(legBetween(b, c)).toMatchObject({ walk: false, minutes: 39 });
  });

  it("says nothing about a stop without a pin", () => {
    expect(legBetween(a, stop("x", 0, 0))).toBeUndefined();
    expect(dayTravel([a, stop("x", 0, 0)])).toBeUndefined();
  });

  it("finds the two stops of a day that are a flight apart", () => {
    const tokyo = stop("tokyo", 35.71, 139.8);
    const kyoto = stop("kyoto", 35.01, 135.77);
    const noPin = stop("noPin", 0, 0);
    const airport = {
      ...stop("airport", 0, 0),
      place: { name: "x", category: "transport" },
    } as Stop;
    expect(farApart([tokyo, noPin, a, b])?.map((s) => s.id)).toEqual(["tokyo", "a"]);
    expect(farApart([tokyo, kyoto])).toBeUndefined();
    expect(farApart([tokyo, airport, a])).toBeUndefined();
    expect(farApart([a])).toBeUndefined();
    expect(Math.round((legBetween(tokyo, a)?.meters ?? 0) / 100_000)).toBe(37);
  });

  it("adds up a day", () => {
    const day = dayTravel([a, b, a, c]);
    expect(Math.round((day?.meters ?? 0) / 1000)).toBe(17);
    expect(day?.mostlyWalking).toBe(true);
  });

  it("finds the minutes a better order saves, and leaves timed stops where they are", () => {
    // a, c, b is 11.1 + 10 km; a, b, c is 11.1 km. At 20 km/h that is 30 minutes less.
    expect(savedMinutes([a, c, b])).toBe(30);
    expect(savedMinutes([a, b, c])).toBe(0);
    expect(savedMinutes([stop("a", 21, 105, "09:00"), c, b])).toBe(30);
    expect(savedMinutes([a, stop("c", 21.1, 105, "09:00"), b])).toBe(0);
    expect(savedMinutes([a, stop("x", 0, 0), b])).toBeUndefined();
  });
});
