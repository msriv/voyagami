import type { components } from "@voyagami/api-client";
import { regionName } from "@voyagami/locale";

export type Destination = components["schemas"]["Destination"];

// What New trip and Explore show before anyone types. Vietnam first because that is where we have
// places. The names match services/api/internal/cities, which holds their photos.
export const suggestedDestinations: Destination[] = [
  { name: "Hanoi", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh", localCurrency: "VND" },
  { name: "Ha Long Bay", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh", localCurrency: "VND" },
  { name: "Ninh Binh", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh", localCurrency: "VND" },
  { name: "Sapa", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh", localCurrency: "VND" },
  { name: "Hue", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh", localCurrency: "VND" },
  { name: "Da Nang", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh", localCurrency: "VND" },
  { name: "Hoi An", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh", localCurrency: "VND" },
  {
    name: "Ho Chi Minh City",
    countryCode: "VN",
    timeZone: "Asia/Ho_Chi_Minh",
    localCurrency: "VND",
  },
  { name: "Bengaluru", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Goa", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Coorg", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Gokarna", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Wayanad", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Pondicherry", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Hampi", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Munnar", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Jaipur", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Udaipur", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Varanasi", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Leh", countryCode: "IN", timeZone: "Asia/Kolkata", localCurrency: "INR" },
  { name: "Tokyo", countryCode: "JP", timeZone: "Asia/Tokyo", localCurrency: "JPY" },
  { name: "Kyoto", countryCode: "JP", timeZone: "Asia/Tokyo", localCurrency: "JPY" },
  { name: "Bali", countryCode: "ID", timeZone: "Asia/Makassar", localCurrency: "IDR" },
  { name: "Lisbon", countryCode: "PT", timeZone: "Europe/Lisbon", localCurrency: "EUR" },
  { name: "Paris", countryCode: "FR", timeZone: "Europe/Paris", localCurrency: "EUR" },
  { name: "New York", countryCode: "US", timeZone: "America/New_York", localCurrency: "USD" },
];

// What each of those is best known for, in the words of the travel style people pick at sign-up.
const interestsOf: Record<string, string[]> = {
  Hanoi: ["cultureHistory", "foodTrails", "slowCafes"],
  "Ha Long Bay": ["beaches"],
  "Ninh Binh": ["mountains", "cultureHistory"],
  Sapa: ["mountains", "roadTrips"],
  Hue: ["cultureHistory", "foodTrails"],
  "Da Nang": ["beaches", "roadTrips"],
  "Hoi An": ["cultureHistory", "beaches", "slowCafes"],
  "Ho Chi Minh City": ["foodTrails", "nightlife", "slowCafes"],
  Bengaluru: ["nightlife", "slowCafes", "foodTrails"],
  Goa: ["beaches", "nightlife", "roadTrips"],
  Coorg: ["mountains", "slowCafes", "roadTrips"],
  Gokarna: ["beaches"],
  Wayanad: ["mountains", "wildlife"],
  Pondicherry: ["beaches", "slowCafes", "roadTrips"],
  Hampi: ["cultureHistory"],
  Munnar: ["mountains", "roadTrips", "wildlife"],
  Jaipur: ["cultureHistory", "foodTrails"],
  Udaipur: ["cultureHistory"],
  Varanasi: ["cultureHistory", "foodTrails"],
  Leh: ["mountains", "roadTrips"],
  Tokyo: ["foodTrails", "nightlife", "cultureHistory"],
  Kyoto: ["cultureHistory", "slowCafes"],
  Bali: ["beaches", "nightlife", "cultureHistory"],
  Lisbon: ["cultureHistory", "foodTrails", "nightlife"],
  Paris: ["cultureHistory", "foodTrails", "slowCafes"],
  "New York": ["nightlife", "foodTrails"],
};
export const knownFor = (d: Destination) => interestsOf[d.name] ?? [];

/** Country name for an ISO region, in English like the names of places. */
export const countryName = (code: string) => regionName(code, "en");

const plain = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The same place, whichever list or search it came from. One may write Hokkaidō, another Hokkaido. */
export const sameDestination = (a: Destination, b: Destination) =>
  a.countryCode === b.countryCode && plain(a.name) === plain(b.name);
