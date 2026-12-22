import { countryName, type Destination } from "./destinations";
import type { Stop } from "./stops";

const inPlanOrder = (stops: Stop[]) =>
  [...stops].sort((a, b) =>
    a.date === b.date ? (a.order < b.order ? -1 : 1) : a.date < b.date ? -1 : 1,
  );

/**
 * The countries a trip goes to, as ISO codes: those of the places it was made for, then any its days
 * add. No country is the main one, and one leaves when its last place does.
 */
export function tripCountries(destinations: Destination[], stops: Stop[]): string[] {
  return [
    ...new Set([
      ...destinations.map((d) => d.countryCode),
      ...inPlanOrder(stops).flatMap((s) => s.place.countryCode ?? []),
    ]),
  ];
}

/** Which countries the plan enters on which day, by date. A place we can't tell is passed over. */
export function countryStarts(stops: Stop[]): Record<string, string[]> {
  const starts: Record<string, string[]> = {};
  let now: string | undefined;
  for (const { date, place } of inPlanOrder(stops)) {
    if (!place.countryCode || place.countryCode === now) continue;
    now = place.countryCode;
    starts[date] = [...(starts[date] ?? []), now];
  }
  return starts;
}

/** Where a found place is, country first so it is never lost at the end of a long address. */
export function whereabouts(countryCode: string | undefined, address: string | undefined): string {
  const country = countryCode ? countryName(countryCode) : "";
  const parts = (address ?? "").split(", ").filter(Boolean);
  const last = parts.at(-1);
  // OpenStreetMap ends an address with the country, sometimes under a longer name.
  if (country && last && (last.includes(country) || country.includes(last))) parts.pop();
  return [country, parts.join(", ")].filter(Boolean).join(" · ");
}
