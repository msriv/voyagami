import { DEMO_CREW, DEMO_DAYS, DEMO_EXPENSES, demoMoney } from "./demoTrip";

describe("demo trip", () => {
  it("adds up the spends and splits them evenly in whole minor units", () => {
    const total = DEMO_EXPENSES.reduce((s, e) => s + e.amountMinor, 0);
    expect(demoMoney()).toEqual({ total, share: Math.floor(total / DEMO_CREW.length) });
    expect(Number.isInteger(demoMoney().share)).toBe(true);
  });

  it("keeps every stop in time order with a real HH:MM and a payer in the crew", () => {
    for (const day of DEMO_DAYS) {
      const times = day.stops.map((s) => s.time);
      expect(times.every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))).toBe(true);
      expect([...times].sort()).toEqual(times);
    }
    expect(DEMO_EXPENSES.every((e) => DEMO_CREW[e.paidBy] !== undefined)).toBe(true);
  });
});
