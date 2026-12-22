import { daysWithStops, directionsUrl, mapPins, regionFor } from "./mapPins";
import type { Stop } from "./stops";

const stop = (id: string, date: string, order: string, lat?: number, lng?: number): Stop => ({
  id,
  tripId: "t",
  date,
  order,
  place: lat === undefined ? { name: id } : { name: id, lat, lng: lng as number },
  timeZone: "UTC",
});

const stops = [
  stop("b", "2099-01-01", "b", 2, 2),
  stop("a", "2099-01-01", "a", 1, 1),
  stop("nopin", "2099-01-01", "c", 0, 0),
  stop("d", "2099-01-02", "a", 4, 4),
];

describe("mapPins", () => {
  it("numbers pins by plan order and skips stops without a pin", () => {
    expect(mapPins(stops, ["2099-01-01"]).map((p) => [p.id, p.number])).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });
  it("runs the numbers on from one day to the next, and still counts a stop without a pin", () => {
    expect(
      mapPins(stops, ["2099-01-01", "2099-01-02"]).map((p) => [p.id, p.number, p.date]),
    ).toEqual([
      ["a", 1, "2099-01-01"],
      ["b", 2, "2099-01-01"],
      ["d", 4, "2099-01-02"],
    ]);
  });
  it("starts one day at 1", () => {
    expect(mapPins(stops, ["2099-01-02"]).map((p) => p.number)).toEqual([1]);
  });
  it("lists days that have stops", () => {
    expect(daysWithStops(stops)).toEqual(["2099-01-01", "2099-01-02"]);
  });
});

describe("directionsUrl", () => {
  it("uses the maps app of the platform", () => {
    expect(directionsUrl("ios", 1, 2, "A b")).toBe("https://maps.apple.com/?daddr=1,2&q=A%20b");
    expect(directionsUrl("android", 1, 2, "A")).toBe("geo:0,0?q=1,2(A)");
    expect(directionsUrl("web", 1, 2, "A")).toContain("destination=1,2");
  });
});

describe("regionFor", () => {
  it("holds every pin with room to spare, and does not zoom in to nothing on one pin", () => {
    const two = regionFor([
      { lat: 21, lng: 105 },
      { lat: 21.2, lng: 105.4 },
    ]);
    expect(two.latitude).toBeCloseTo(21.1);
    expect(two.longitude).toBeCloseTo(105.2);
    expect(two.latitudeDelta).toBeGreaterThan(0.2);
    expect(two.longitudeDelta).toBeGreaterThan(0.4);
    expect(regionFor([{ lat: 21, lng: 105 }])).toMatchObject({
      latitudeDelta: 0.012,
      longitudeDelta: 0.012,
    });
  });
});
