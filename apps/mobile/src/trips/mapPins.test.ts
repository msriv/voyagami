import {
  daysWithStops,
  directionsUrl,
  joinPins,
  mapPins,
  type Pin,
  regionFor,
  scaleOf,
} from "./mapPins";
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

describe("joinPins", () => {
  const pin = (number: number, lat: number, lng: number): Pin => ({
    id: `p${number}`,
    number,
    name: "",
    lat,
    lng,
    date: "2099-01-01",
  });
  const ids = (pins: Pin[], scale: number, gap = 40) =>
    joinPins(pins, scale, gap).map((g) => g.pins.map((p) => p.number));

  it("joins only what overlaps at this scale", () => {
    const pins = [pin(1, 0, 0), pin(2, 0, 5), pin(3, 0, 1)];
    expect(ids(pins, 10)).toEqual([[1, 3], [2]]);
    expect(ids(pins, 100)).toEqual([[1], [2], [3]]);
  });
  it("puts a joined pin in the middle, and joins it on to one it then meets", () => {
    // 3 is too far from 1 and from 2, but not from the middle of the two.
    const pins = [pin(1, 0, 0), pin(2, 0, 3.8), pin(3, 3.6, 1.9)];
    expect(ids(pins.slice(1), 10)).toEqual([[2], [3]]);
    expect(ids(pins, 10)).toEqual([[1, 2, 3]]);
    expect(joinPins(pins.slice(0, 2), 10, 40)[0]).toMatchObject({ lat: 0, lng: 1.9 });
  });
  it("counts a degree north as longer than one east, as the map draws it", () => {
    expect(ids([pin(1, 60, 0), pin(2, 60, 3)], 10)).toEqual([[1, 2]]);
    expect(ids([pin(1, 60, 0), pin(2, 63, 0)], 10)).toEqual([[1], [2]]);
  });
});

describe("scaleOf", () => {
  it("goes by the side of the region that fits the map tighter", () => {
    const region = { latitude: 60, longitude: 0, latitudeDelta: 1, longitudeDelta: 1 };
    expect(scaleOf(region, { width: 360, height: 360 })).toBeCloseTo(180);
    expect(scaleOf(region, { width: 100, height: 360 })).toBeCloseTo(100);
  });
});
