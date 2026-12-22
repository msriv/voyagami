import { minorDigits } from "@voyagami/locale";

/**
 * Reads what someone typed as an amount, in whole minor units of the currency. Accepts "." or ","
 * as the decimal mark and ignores spaces. Returns undefined for zero, negatives, junk, or more
 * decimals than the currency has.
 * shortcut: no thousands separators ("1,234.50" is refused), until the amount field is a keypad.
 */
export function parseAmount(text: string, currency: string): number | undefined {
  const digits = minorDigits(currency);
  const m = /^(\d+)(?:[.,](\d*))?$/.exec(text.replace(/\s/g, ""));
  if (!m) return undefined;
  const fraction = m[2] ?? "";
  if (fraction.length > digits) return undefined;
  const minor = Number(m[1] + fraction.padEnd(digits, "0"));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : undefined;
}

/** Whole minor units as the plain text the amount field takes, such as "12.50" or "125000". */
export function minorToText(minor: number, currency: string): string {
  const digits = minorDigits(currency);
  const text = String(minor).padStart(digits + 1, "0");
  return digits === 0 ? text : `${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

/** Today's calendar date in a time zone, as YYYY-MM-DD. */
export function todayIn(timeZone: string, now = new Date()): string {
  // Not for display: en-CA is only used because it writes YYYY-MM-DD.
  // eslint-disable-next-line no-restricted-properties
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

/** The time now in a time zone, as HH:MM, to compare with a stop's start. */
export function timeIn(timeZone: string, now = new Date()): string {
  // Not for display: en-GB is only used because it writes 24 hours with a leading zero.
  // eslint-disable-next-line no-restricted-properties
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(
    now,
  );
}

export type RateRatio = { numerator: number; denominator: number };

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * Reads a typed rate ("how many TO for one FROM", e.g. "25000" for VND per USD) into the minor-unit
 * ratio the API stores. Undefined for junk, zero, or numbers too long to hold exactly.
 */
export function rateFromMajor(text: string, from: string, to: string): RateRatio | undefined {
  const m = /^(\d+)(?:[.,](\d{0,6}))?$/.exec(text.replace(/\s/g, ""));
  if (!m) return undefined;
  const fraction = m[2] ?? "";
  const scaled = Number(m[1] + fraction);
  if (!Number.isSafeInteger(scaled) || scaled < 1) return undefined;
  let numerator = scaled * 10 ** minorDigits(to);
  let denominator = 10 ** fraction.length * 10 ** minorDigits(from);
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) return undefined;
  const g = gcd(numerator, denominator);
  numerator /= g;
  denominator /= g;
  return { numerator, denominator };
}

/** The rate as "TO per one FROM" in major units, for showing and editing. */
export function rateToMajor(r: RateRatio, from: string, to: string): number {
  return (r.numerator / r.denominator) * 10 ** (minorDigits(from) - minorDigits(to));
}

/** True when one FROM is worth less than one TO, so the rate reads better the other way round. */
export function readsBackwards(r: RateRatio, from: string, to: string): boolean {
  return rateToMajor(r, from, to) < 1;
}

/** The same rate from the other side. */
export const flipRate = (r: RateRatio): RateRatio => ({
  numerator: r.denominator,
  denominator: r.numerator,
});

/**
 * The rate the way round people read it: one unit of the stronger currency in the weaker one, so
 * rupees for dong is "₹1 = ₫282" and not "₫1 = ₹0.00".
 */
export function readableRate(r: RateRatio, from: string, to: string) {
  const flip = readsBackwards(r, from, to);
  const [one, other] = flip ? [to, from] : [from, to];
  return {
    one,
    other,
    otherMinor: convertMinor(10 ** minorDigits(one), flip ? flipRate(r) : r),
  };
}

/** Original minor units to settlement minor units, rounded half away from zero like the server. */
export function convertMinor(minor: number, r: RateRatio): number {
  return Math.round((minor * r.numerator) / r.denominator);
}

/**
 * Splits whole minor units by weight, the way the server does: everyone gets the whole part of their
 * share, and what is left goes one each to the biggest fractions, then by ID. It always adds up.
 */
export function shareOut(
  total: number,
  parts: { uid: string; weight: number }[],
): Record<string, number> {
  const sum = parts.reduce((n, p) => n + p.weight, 0);
  if (sum <= 0) return {};
  const rows = parts.map(({ uid, weight }) => {
    const whole = Math.floor((total * weight) / sum);
    return { uid, whole, rest: total * weight - whole * sum };
  });
  const spare = total - rows.reduce((n, r) => n + r.whole, 0);
  rows.sort((a, b) => b.rest - a.rest || (a.uid < b.uid ? -1 : 1));
  return Object.fromEntries(rows.map((r, i) => [r.uid, r.whole + (i < spare ? 1 : 0)]));
}
