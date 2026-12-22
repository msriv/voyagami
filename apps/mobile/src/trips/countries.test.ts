import { countryStarts, tripCountries, whereabouts } from "./countries";
import type { Stop } from "./stops";

const at = (date: string, order: string, countryCode?: string) =>
  ({ id: date + order, date, order, place: { name: "x", countryCode } }) as Stop;
const tokyo = { name: "Tokyo", countryCode: "JP", timeZone: "Asia/Tokyo" };

describe("the countries of a trip", () => {
  it("come from its places and its days, in the order of the plan", () => {
    const stops = [at("2028-03-13", "a", "VN"), at("2028-03-12", "b", "TH"), at("2028-03-10", "a")];
    expect(tripCountries([tokyo], stops)).toEqual(["JP", "TH", "VN"]);
    // The last place in a country takes it along.
    expect(tripCountries([tokyo], stops.slice(1))).toEqual(["JP", "TH"]);
    expect(tripCountries([tokyo], [])).toEqual(["JP"]);
  });

  it("start on the day the plan enters them, and again on the way back", () => {
    const stops = [
      at("2028-03-14", "a", "JP"),
      at("2028-03-10", "a", "JP"),
      at("2028-03-11", "a", "JP"),
      at("2028-03-12", "b", "VN"),
      at("2028-03-12", "a", "JP"),
      at("2028-03-13", "a"),
    ];
    expect(countryStarts(stops)).toEqual({
      "2028-03-10": ["JP"],
      "2028-03-12": ["VN"],
      "2028-03-14": ["JP"],
    });
  });
});

it("says the country of a found place first, and once", () => {
  expect(whereabouts("VN", "10 Ly Quoc Su, Hanoi, Vietnam")).toBe("Vietnam · 10 Ly Quoc Su, Hanoi");
  expect(whereabouts("VN", "10 Ly Quoc Su, Hanoi")).toBe("Vietnam · 10 Ly Quoc Su, Hanoi");
  expect(whereabouts("US", "Broadway, New York, United States of America")).toBe(
    "United States · Broadway, New York",
  );
  expect(whereabouts("JP", "Japan")).toBe("Japan");
  expect(whereabouts(undefined, "10 Ly Quoc Su")).toBe("10 Ly Quoc Su");
  expect(whereabouts("JP", undefined)).toBe("Japan");
});
