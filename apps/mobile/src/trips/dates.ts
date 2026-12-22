// Calendar dates travel as "YYYY-MM-DD" strings, never as Dates with a time zone attached.

export const toIso = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export const isoToDate = (iso: string) => {
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

export const daysBetween = (start: string, end: string) =>
  Math.round((isoToDate(end).getTime() - isoToDate(start).getTime()) / 86_400_000) + 1;

export interface DateRange {
  start?: string;
  end?: string;
}

/** First tap sets the start, the next later (or same) day sets the end, anything else starts again. */
export function pickDay(range: DateRange, day: string): DateRange {
  if (!range.start || range.end || day < range.start) return { start: day };
  return { start: range.start, end: day };
}

/** The trip's fixed first and last day, or how many days when they are not fixed. As the API has it. */
export interface TripDates extends DateRange {
  flexible?: { days: number; month?: string };
  /** While the dates are flexible: the first day the trip had when its stops got their days. */
  planStart?: string;
}

/**
 * How many days every stop moves when the trip gets new dates. The server does the moving, in
 * services/api/internal/model/planmove.go; this says it before saving. Both are tested with the
 * same cases.
 */
export function planShift(from: TripDates, to: DateRange, stopDays: string[]): number {
  if (!to.start || !to.end) return 0;
  const within = (a: DateRange, b: DateRange) =>
    (a.start ?? "") >= (b.start ?? "") && (a.end ?? "") <= (b.end ?? "");
  // Only longer or shorter at either end: the plan stays where it is.
  if (from.start && (within(from, to) || within(to, from))) return 0;
  let start = from.start ?? from.planStart;
  if (!start) {
    start = [...stopDays].sort()[0];
    if (!start || (start >= to.start && start <= to.end)) return 0;
  }
  return daysBetween(start, to.start) - 1;
}

export const addDays = (iso: string, n: number) =>
  new Date(isoToDate(iso).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The days a plan or journal shows: the trip's own, and the ones outside its dates that still hold
 * something, so nothing is out of reach after the dates change.
 */
export function shownDays({ start, end }: DateRange, used: string[]) {
  const fixed = start && end ? { start, end } : undefined;
  const outside = [
    ...new Set(used.filter((d) => !fixed || d < fixed.start || d > fixed.end)),
  ].sort();
  const days = fixed ? daysInRange(fixed.start, fixed.end) : [];
  return { days, outside, all: [...days, ...outside].sort() };
}

/** The cells of a month: blanks before day 1 (so the first day lands under its weekday), then every day. */
export function monthCells(year: number, month: number, firstWeekday: number): (string | null)[] {
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() - firstWeekday + 7) % 7;
  const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return [
    ...Array<null>(lead).fill(null),
    ...Array.from({ length: count }, (_, i) => toIso(year, month, i + 1)),
  ];
}

/** Every day from start to end inclusive, as ISO strings. Stops at `max` so a typo cannot build a huge list. */
export function daysInRange(start: string, end: string, max = 60): string[] {
  const n = Math.min(daysBetween(start, end), max);
  const first = isoToDate(start).getTime();
  return Array.from({ length: n }, (_, i) =>
    new Date(first + i * 86_400_000).toISOString().slice(0, 10),
  );
}
