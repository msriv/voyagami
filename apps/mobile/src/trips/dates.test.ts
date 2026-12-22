import {
  addDays,
  daysBetween,
  daysInRange,
  monthCells,
  pickDay,
  planShift,
  shownDays,
} from "./dates";

describe("trip dates", () => {
  it("counts days inclusive", () => {
    expect(daysBetween("2026-11-19", "2026-11-27")).toBe(9);
    expect(daysBetween("2026-02-28", "2026-03-01")).toBe(2);
  });
  it("picks a start, then an end, then starts again", () => {
    const a = pickDay({}, "2026-11-19");
    expect(a).toEqual({ start: "2026-11-19" });
    const b = pickDay(a, "2026-11-27");
    expect(b).toEqual({ start: "2026-11-19", end: "2026-11-27" });
    expect(pickDay(b, "2026-12-01")).toEqual({ start: "2026-12-01" });
    expect(pickDay(a, "2026-11-10")).toEqual({ start: "2026-11-10" });
  });
  it("lines day 1 up under its weekday", () => {
    // 1 Nov 2026 is a Sunday.
    expect(monthCells(2026, 10, 0)[0]).toBe("2026-11-01");
    expect(monthCells(2026, 10, 1).slice(0, 6)).toEqual([null, null, null, null, null, null]);
    expect(monthCells(2026, 10, 1)).toHaveLength(6 + 30);
  });
  it("lists every day in a range and caps long ones", () => {
    expect(daysInRange("2026-02-27", "2026-03-02")).toEqual([
      "2026-02-27",
      "2026-02-28",
      "2026-03-01",
      "2026-03-02",
    ]);
    expect(daysInRange("2026-01-01", "2026-12-31", 5)).toHaveLength(5);
  });

  const range = (start: string, end: string) => ({ start, end });
  const flexible = (planStart?: string) => ({
    flexible: { days: 7 },
    ...(planStart ? { planStart } : null),
  });
  const may = range("2027-05-03", "2027-05-10");
  const june = range("2027-06-01", "2027-06-07");
  // The same cases are in services/api/internal/model/planmove_test.go: the server does the moving.
  it.each([
    ["moved later", may, range("2027-05-05", "2027-05-12"), ["2027-05-04"], 2],
    ["moved earlier", may, range("2027-04-28", "2027-05-05"), ["2027-05-04"], -5],
    [
      "moved over a leap day",
      range("2028-02-27", "2028-02-28"),
      range("2028-03-01", "2028-03-02"),
      ["2028-02-27"],
      3,
    ],
    ["moved and shorter", may, range("2027-06-01", "2027-06-03"), ["2027-05-03"], 29],
    ["same dates again", may, may, ["2027-05-04"], 0],
    ["a day added in front", may, range("2027-05-02", "2027-05-10"), ["2027-05-04"], 0],
    ["shorter at both ends", may, range("2027-05-05", "2027-05-08"), ["2027-05-03"], 0],
    ["flexible to fixed", flexible("2027-05-03"), june, ["2027-05-04"], 29],
    ["first dates, no plan", flexible(), june, [], 0],
    ["first dates, plan already inside", flexible(), june, ["2027-06-02"], 0],
    ["first dates, plan elsewhere", flexible(), june, ["2027-06-04", "2027-05-31"], 1],
  ])("moves the plan with the trip: %s", (_, from, to, stopDays, days) => {
    expect(planShift(from, to, stopDays)).toBe(days);
  });

  it("moves a day over the end of a month", () => {
    expect(addDays("2027-04-30", 1)).toBe("2027-05-01");
    expect(addDays("2027-05-01", -1)).toBe("2027-04-30");
  });

  it("keeps showing days outside the dates that still hold something", () => {
    const got = shownDays(range("2027-05-03", "2027-05-04"), [
      "2027-05-03",
      "2027-05-09",
      "2027-05-01",
      "2027-05-09",
    ]);
    expect(got.days).toEqual(["2027-05-03", "2027-05-04"]);
    expect(got.outside).toEqual(["2027-05-01", "2027-05-09"]);
    expect(got.all).toEqual(["2027-05-01", "2027-05-03", "2027-05-04", "2027-05-09"]);
    expect(shownDays({}, ["2027-05-09"]).all).toEqual(["2027-05-09"]);
  });
});
