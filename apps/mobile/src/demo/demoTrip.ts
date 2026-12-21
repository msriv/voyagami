import type { en } from "@/i18n/en";
import type { IconName } from "@/ui/icons";

type Demo = (typeof en)["demo"];

/**
 * A sample trip bundled with the app so the tour can show a real plan before the person has one.
 * Read-only and never sent to the API. Words live in the strings under `demo`; this file holds
 * the shape: keys, times, minutes and money (whole minor units, as everywhere else).
 */
export interface DemoStop {
  /** Key under `demo.stops` for its name and note. */
  key: keyof Demo["stops"];
  /** Local start time, HH:MM. */
  time: string;
  minutes: number;
  icon: IconName;
}

export interface DemoDay {
  /** Key under `demo.days` for the day's theme. */
  key: keyof Demo["days"];
  stops: DemoStop[];
}

export interface DemoExpense {
  /** Key under `demo.expenses`. */
  key: keyof Demo["expenses"];
  amountMinor: number;
  /** Index into DEMO_CREW. */
  paidBy: number;
}

/** Hanoi is the pilot city, so the sample matches the places data the app has. */
export const DEMO_COUNTRY = "VN";
export const DEMO_CURRENCY = "VND";

/** Sample people. Names are data, like the Bengaluru persona in the mocks. */
export const DEMO_CREW: readonly string[] = ["Asha", "Dev", "Meera", "Kabir"];

export const DEMO_DAYS: DemoDay[] = [
  {
    key: "d1",
    stops: [
      { key: "oldQuarter", time: "09:00", minutes: 90, icon: "pin" },
      { key: "banhMi", time: "11:00", minutes: 45, icon: "star" },
      { key: "temple", time: "14:00", minutes: 90, icon: "book" },
      { key: "puppets", time: "18:30", minutes: 60, icon: "ticket" },
    ],
  },
  {
    key: "d2",
    stops: [
      { key: "hoanKiem", time: "06:30", minutes: 45, icon: "compass" },
      { key: "eggCoffee", time: "09:00", minutes: 30, icon: "star" },
      { key: "trainStreet", time: "11:00", minutes: 40, icon: "pin" },
      { key: "longBien", time: "17:00", minutes: 60, icon: "map" },
    ],
  },
  {
    key: "d3",
    stops: [
      { key: "pho", time: "08:00", minutes: 40, icon: "star" },
      { key: "westLake", time: "10:00", minutes: 90, icon: "compass" },
      { key: "nightMarket", time: "19:00", minutes: 90, icon: "wallet" },
    ],
  },
];

export const DEMO_EXPENSES: DemoExpense[] = [
  { key: "puppets", amountMinor: 400_000, paidBy: 0 },
  { key: "coffee", amountMinor: 180_000, paidBy: 1 },
  { key: "dinner", amountMinor: 1_200_000, paidBy: 2 },
];

/** Total spent and each person's even share, rounded down to a whole minor unit. */
export function demoMoney(): { total: number; share: number } {
  const total = DEMO_EXPENSES.reduce((sum, e) => sum + e.amountMinor, 0);
  return { total, share: Math.floor(total / DEMO_CREW.length) };
}
