import { Linking, StyleSheet } from "react-native";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";

import { localStore } from "../src/local/store";
import { json, mockApi, routes } from "../test-utils/api";

const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn((k: string) => Promise.resolve(mockStore.get(k) ?? null)),
  setItemAsync: jest.fn((k: string, v: string) => Promise.resolve(void mockStore.set(k, v))),
  deleteItemAsync: jest.fn((k: string) => Promise.resolve(void mockStore.delete(k))),
}));
jest.mock("expo-font", () => ({ useFonts: () => [true, null] }));
jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));

beforeEach(() => {
  mockStore.clear();
  mockStore.set("voyagami.accessToken", "a");
  mockStore.set("voyagami.refreshToken", "r");
  mockStore.set("voyagami.onboarded", "1");
});

const mockSaved = jest.fn((): unknown[] => []);
jest.mock("@/maps/offline", () => ({
  ...jest.requireActual("@/maps/offline"),
  savedMaps: () => mockSaved(),
}));

const stop = (id: string, date: string, order: string, name: string, extra = {}) => ({
  ...extra,
  id,
  tripId: "t1",
  date,
  order,
  place: { name, lat: 21, lng: 105 },
  timeZone: "UTC",
});

describe("Trip map", () => {
  it("lists numbered places and filters by day", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, { id: "t1" }),
      "GET /v1/trips/t1/stops": () =>
        json(200, {
          stops: [
            stop("a", "2099-11-19", "a", "Pho Thin", { startLocal: "08:30", note: "Cash only" }),
            stop("b", "2099-11-19", "b", "Hoan Kiem Lake"),
            stop("c", "2099-11-20", "a", "Temple of Literature"),
          ],
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/map" });
    expect(await screen.findByText("1. Pho Thin")).toBeTruthy();
    expect(screen.getByText("2. Hoan Kiem Lake")).toBeTruthy();
    expect(screen.getByText("3. Temple of Literature")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "pin 3. Temple of Literature", hidden: true }),
    ).toBeTruthy();
    await fireEvent.press(screen.getAllByRole("button", { name: /20/ })[0] as never);
    expect(screen.queryByText("1. Pho Thin")).toBeNull();
    expect(screen.getByText("1. Temple of Literature")).toBeTruthy();
  });

  it("shows a callout with time and notes, and opens directions", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, { id: "t1" }),
      "GET /v1/trips/t1/stops": () =>
        json(200, {
          stops: [
            stop("a", "2099-11-19", "a", "Pho Thin", { startLocal: "08:30", note: "Cash only" }),
          ],
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/map" });
    await fireEvent.press(
      await screen.findByRole("button", { name: "pin 1. Pho Thin", hidden: true }),
    );
    expect(screen.getByText("Cash only")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Directions" }));
    expect(open.mock.calls[0]?.[0]).toContain("21,105");
  });

  it("never lets a long list squeeze the days or push the callout off the screen", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, { id: "t1" }),
      "GET /v1/trips/t1/stops": () =>
        json(200, { stops: [stop("a", "2099-11-19", "a", "Pho Thin")] }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/map" });
    await fireEvent.press(
      await screen.findByRole("button", { name: "pin 1. Pho Thin", hidden: true }),
    );
    const scroller = (name: string) => {
      let node = screen.getByRole("button", { name }).parent;
      while (node && node.type !== "RCTScrollView") node = node.parent;
      return node;
    };
    const days = scroller("All days");
    expect(StyleSheet.flatten(days?.props.style)).toMatchObject({ flexGrow: 0, flexShrink: 0 });
    const list = scroller("Directions");
    expect(list).toBeTruthy();
    expect(list).not.toBe(days);
  });

  it("explains an empty plan", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, { id: "t1" }),
      "GET /v1/trips/t1/stops": () => json(200, { stops: [] }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/map" });
    expect(await screen.findByText(/Add places to your itinerary/)).toBeTruthy();
  });

  it("draws the saved map when the server cannot be reached, and credits it", async () => {
    mockSaved.mockReturnValue([
      {
        cityId: "hanoi",
        name: "Hanoi",
        size: 9_000_000,
        minZoom: 10,
        maxZoom: 16,
        bounds: [104, 20, 106, 22],
        path: "/doc/maps/hanoi/{z}/{x}/{y}.png",
      },
    ]);
    const stops = [stop("a", "2099-11-19", "a", "Pho Thin")];
    await localStore().put("stops:t1", { trip: { id: "t1" }, stops });
    mockApi({ "GET /v1/me": () => json(200, { id: "u1" }) });
    await renderRouter(routes, { initialUrl: "/trips/t1/map" });
    expect(await screen.findByText(/You're offline/)).toBeTruthy();
    expect(screen.getByText(/OpenStreetMap contributors/)).toBeTruthy();
    expect(
      screen.getByTestId("tiles /doc/maps/hanoi/{z}/{x}/{y}.png", { includeHiddenElements: true }),
    ).toBeTruthy();
  });
});
