export type Clock = "12h" | "24h";

interface Options {
  /** IANA zone such as "Asia/Ho_Chi_Minh". Defaults to the device's. A trip uses its own zone. */
  timeZone?: string;
}

/** A calendar date in the viewer's format, for example "21 Nov" or "Nov 21". Add the year with `withYear`. */
export function formatDate(
  date: Date | number,
  locale: string,
  { timeZone, withYear = false }: Options & { withYear?: boolean } = {},
): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : null),
    ...(timeZone ? { timeZone } : null),
  }).format(date);
}

/** The short name of the weekday a date falls on, for example "Fri". */
export function formatWeekday(
  date: Date | number,
  locale: string,
  { timeZone }: Options = {},
): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    ...(timeZone ? { timeZone } : null),
  }).format(date);
}

/** The viewer's own clock setting for a locale, used when the device does not say. */
export function defaultClock(locale: string): Clock {
  const cycle = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hourCycle;
  return cycle === "h23" || cycle === "h24" ? "24h" : "12h";
}

/** A time of day, 12 or 24 hour as the viewer prefers. */
export function formatTime(
  date: Date | number,
  locale: string,
  { timeZone, clock = defaultClock(locale) }: Options & { clock?: Clock } = {},
): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hour12: clock === "12h",
    ...(timeZone ? { timeZone } : null),
  }).format(date);
}

/** A month and year for a calendar heading, for example "November 2026", "Nov 2026" when short, or just "November" without the year. The date is read in UTC, like every calendar date. */
export function formatMonth(
  date: Date | number,
  locale: string,
  { short = false, year = true }: { short?: boolean; year?: boolean } = {},
): string {
  return new Intl.DateTimeFormat(locale, {
    month: short ? "short" : "long",
    ...(year ? { year: "numeric" as const } : null),
    timeZone: "UTC",
  }).format(date);
}

/** First day of the week for a locale, 0 = Sunday to 6 = Saturday. Falls back to Monday when the platform cannot say. */
export function firstWeekday(locale: string): number {
  // Platforms expose this as a getter (V8) or a method (Safari, Hermes).
  try {
    const l = new Intl.Locale(locale) as unknown as {
      weekInfo?: { firstDay: number };
      getWeekInfo?: () => { firstDay: number };
    };
    const info = l.getWeekInfo?.() ?? l.weekInfo;
    return info ? info.firstDay % 7 : 1;
  } catch {
    // Some phone engines have no Intl.Locale; Monday is a safe default.
    return 1;
  }
}

/** Short weekday names in calendar order for a locale, starting on its first weekday. */
export function weekdayLabels(locale: string): string[] {
  const first = firstWeekday(locale);
  const fmt = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" });
  // 2023-01-01 was a Sunday.
  return Array.from({ length: 7 }, (_, i) => fmt.format(Date.UTC(2023, 0, 1 + ((first + i) % 7))));
}
