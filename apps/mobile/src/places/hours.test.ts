import { opensOn } from "./hours";

const weekdays = [{ day: "mon", open: "09:00", close: "17:00" }] as const;

it("knows the days a place opens, and says nothing when its hours are unknown", () => {
  expect(opensOn([...weekdays], ["2027-01-25"])).toBe(true); // a Monday
  expect(opensOn([...weekdays], ["2027-01-24", "2027-01-26"])).toBe(false);
  expect(opensOn(undefined, ["2027-01-25"])).toBeUndefined();
});
