import type { Stop } from "./stops";
import { nextStop } from "./LiveToday";
import { ago } from "./ago";

const stop = (id: string, startLocal?: string) =>
  ({ id, ...(startLocal ? { startLocal } : null) }) as Stop;

describe("nextStop", () => {
  it("is the first one still to come", () => {
    const day = [stop("a", "07:30"), stop("b"), stop("c", "12:30")];
    expect(nextStop(day, "07:00")?.id).toBe("a");
    expect(nextStop(day, "07:31")?.id).toBe("c");
    expect(nextStop(day, "13:00")).toBeUndefined();
  });
  it("is the first of a day without times", () => {
    expect(nextStop([stop("a"), stop("b")], "18:00")?.id).toBe("a");
    expect(nextStop([], "18:00")).toBeUndefined();
  });
});

describe("ago", () => {
  const t = ((key: string, o?: { count: number }) => `${key} ${o?.count ?? ""}`.trim()) as never;
  const now = Date.parse("2026-12-22T12:00:00Z");
  it("goes from minutes to days to the date", () => {
    expect(ago("2026-12-22T11:59:40Z", t, "en-US", now)).toBe("ago.now");
    expect(ago("2026-12-22T11:01:00Z", t, "en-US", now)).toBe("ago.minutes 59");
    expect(ago("2026-12-21T13:00:00Z", t, "en-US", now)).toBe("ago.hours 23");
    expect(ago("2026-12-16T11:00:00Z", t, "en-US", now)).toBe("ago.days 6");
    expect(ago("2026-12-01T12:00:00Z", t, "en-US", now)).toBe("Dec 1");
  });
});
