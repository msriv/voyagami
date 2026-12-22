import { applyOrder, displayTime, moveBody, parsePin, stopsOn, type Stop } from "./stops";

const stop = (id: string, date: string, order: string): Stop => ({
  id,
  tripId: "t",
  date,
  order,
  place: { name: id },
  timeZone: "UTC",
});

describe("stops", () => {
  it("keeps one day's stops in plan order", () => {
    const all = [
      stop("c", "2026-11-02", "b"),
      stop("a", "2026-11-01", "a"),
      stop("b", "2026-11-02", "a"),
    ];
    expect(stopsOn(all, "2026-11-02").map((s) => s.id)).toEqual(["b", "c"]);
    expect(stopsOn(all, "2026-11-03")).toEqual([]);
  });

  it("shows times in the viewer's clock", () => {
    expect(displayTime("14:05", "en-US")).toMatch(/2:05\s?PM/);
    expect(displayTime("14:05", "en-GB")).toBe("14:05");
    expect(displayTime("", "en-US")).toBe("");
  });

  describe("moveBody", () => {
    const day = [
      stop("a", "2026-11-01", "a"),
      stop("b", "2026-11-01", "b"),
      stop("c", "2026-11-01", "c"),
      stop("x", "2026-11-02", "a"),
    ];
    const at = (id: string) => day.find((s) => s.id === id) as Stop;

    it("puts a stop before another on its day, or at the end", () => {
      expect(moveBody(day, at("b"), "2026-11-01", 0)).toEqual({ beforeStopId: "a" });
      expect(moveBody(day, at("a"), "2026-11-01", 1)).toEqual({ beforeStopId: "c" });
      expect(moveBody(day, at("a"), "2026-11-01", 2)).toEqual({ date: "2026-11-01" });
    });

    it("keeps to the day's length, and says nothing when the stop stays", () => {
      expect(moveBody(day, at("c"), "2026-11-01", -5)).toEqual({ beforeStopId: "a" });
      expect(moveBody(day, at("a"), "2026-11-01", 9)).toEqual({ date: "2026-11-01" });
      expect(moveBody(day, at("b"), "2026-11-01", 1)).toBeUndefined();
      expect(moveBody(day, at("c"), "2026-11-01", 9)).toBeUndefined();
    });

    it("moves to any place on another day", () => {
      expect(moveBody(day, at("a"), "2026-11-02", 0)).toEqual({
        date: "2026-11-02",
        beforeStopId: "x",
      });
      expect(moveBody(day, at("a"), "2026-11-02", 1)).toEqual({ date: "2026-11-02" });
      expect(moveBody(day, at("a"), "2026-11-03", 4)).toEqual({ date: "2026-11-03" });
    });
  });

  it("reads a pasted pin and nothing else", () => {
    expect(parsePin("21.03, 105.85")).toEqual({ lat: 21.03, lng: 105.85 });
    expect(parsePin(" (-33.86,151.2) ")).toEqual({ lat: -33.86, lng: 151.2 });
    expect(parsePin("91, 10")).toBeUndefined();
    expect(parsePin("10, 181")).toBeUndefined();
    expect(parsePin("21")).toBeUndefined();
    expect(parsePin("Pho 10, 24 Ly Quoc Su")).toBeUndefined();
  });

  it("applies a new order to one day and leaves other days alone", () => {
    const all = [
      stop("a", "2026-11-01", "a"),
      stop("b", "2026-11-01", "b"),
      stop("c", "2026-11-01", "c"),
      stop("x", "2026-11-02", "a"),
    ];
    const next = applyOrder(all, "2026-11-01", ["c", "a", "b"]);
    expect(stopsOn(next, "2026-11-01").map((s) => s.id)).toEqual(["c", "a", "b"]);
    expect(stopsOn(next, "2026-11-02").map((s) => s.id)).toEqual(["x"]);
  });
});
