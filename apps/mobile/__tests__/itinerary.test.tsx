import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { json, mockApi, routes } from "../test-utils/api";
import { turn } from "../test-utils/wheel";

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

const trip = (role: string, dates: object = { start: "2099-11-19", end: "2099-11-21" }) => ({
  id: "t1",
  title: "Hanoi food week",
  ownerId: "u1",
  destinations: [{ name: "Hanoi", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh" }],
  dates,
  timeZone: "Asia/Ho_Chi_Minh",
  settlementCurrency: "VND",
  status: "planned",
  role,
});

const stop = (id: string, name: string, date: string, order: string, extra: object = {}) => ({
  id,
  tripId: "t1",
  date,
  order,
  place: { name, lat: 21, lng: 105 },
  timeZone: "Asia/Ho_Chi_Minh",
  ...extra,
});

const base = (role = "owner", stops: object[] = []) => ({
  "GET /v1/me": () => json(200, { id: "u1" }),
  "GET /v1/trips/t1": () => json(200, trip(role)),
  "GET /v1/trips/t1/stops": () => json(200, { stops }),
});

describe("Itinerary", () => {
  it("shows one day at a time, with the empty day state", async () => {
    mockApi(
      base("owner", [
        stop("s2", "Egg coffee", "2099-11-19", "b", { startLocal: "09:30", durationMin: 45 }),
        stop("s1", "Old Quarter walk", "2099-11-19", "a"),
        stop("s3", "Ha Long cruise", "2099-11-20", "a"),
      ]),
    );
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    expect(await screen.findByText("Old Quarter walk")).toBeTruthy();
    expect(screen.getByText("Egg coffee")).toBeTruthy();
    expect(screen.getByText("45 min")).toBeTruthy();
    expect(screen.queryByText("Ha Long cruise")).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: /^Day 2/ }));
    expect(screen.getByText("Ha Long cruise")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: /^Day 3/ }));
    expect(screen.getByText("Nothing planned for this day yet.")).toBeTruthy();
  });

  it("sums up the day, the way between stops, and who said something", async () => {
    let asked = "";
    mockApi({
      "GET /v1/climate": (r) => {
        asked = r.url;
        return json(200, { averageC: [16, 18, 21, 24, 28, 29, 29, 28, 27, 25, 21.3, 18] });
      },
      ...base("owner", [
        stop("s1", "Old Quarter walk", "2099-11-20", "a"),
        stop("s2", "Egg coffee", "2099-11-20", "b", {
          place: { name: "Egg coffee", lat: 21.01, lng: 105 },
        }),
      ]),
      "GET /v1/trips/t1/comments": () =>
        json(200, {
          comments: ["c1", "c2"].map((id) => ({
            id,
            targetType: "stop",
            targetId: "s2",
            text: "x",
            authorId: "u1",
            createdAt: "2099-01-01T00:00:00Z",
          })),
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary?date=2099-11-20" });
    expect(await screen.findByText("Day 2, Nov 20")).toBeTruthy();
    expect(await screen.findByText("Usually about 70°F in November")).toBeTruthy();
    expect(asked).toContain("lat=21&lng=105");
    expect(screen.getByText("2 stops · about 0.9 mi · mostly walking")).toBeTruthy();
    expect(screen.getByText("About 19 min on foot")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "2 comments on Egg coffee" })).toBeTruthy();
  });

  it("maps the chosen day in plan order, and opens the full map", async () => {
    mockApi(
      base("owner", [
        stop("s1", "Old Quarter walk", "2099-11-19", "a"),
        stop("s2", "Egg coffee", "2099-11-19", "b"),
        {
          ...stop("s3", "Dinner somewhere", "2099-11-20", "a"),
          place: { name: "x", lat: 0, lng: 0 },
        },
      ]),
    );
    const view = await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    const pins = () =>
      screen
        .queryAllByRole("button", { name: /^pin /, hidden: true })
        .map((p) => p.props.accessibilityLabel);
    await screen.findByText("Egg coffee");
    expect(pins()).toEqual(["pin 1. Old Quarter walk", "pin 2. Egg coffee"]);

    await fireEvent.press(screen.getByRole("button", { name: /^Day 2/ }));
    expect(pins()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Open the full map" })).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: /^Day 1/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Open the full map" }));
    await waitFor(() => expect(view.getPathname()).toBe("/trips/t1/map"));
  });

  it("opens Add a place for the chosen day", async () => {
    mockApi(base());
    const view = await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Day 2/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Add a stop" }));
    expect(await screen.findByText("Add a place")).toBeTruthy();
    expect(view.getPathnameWithParams()).toBe("/trips/t1/add-place?date=2099-11-20");
  });

  it("edits and removes a stop", async () => {
    const calls = mockApi({
      ...base("editor", [stop("s1", "Old Quarter walk", "2099-11-19", "a")]),
      "PATCH /v1/trips/t1/stops/s1": () =>
        json(200, stop("s1", "Old Quarter walk", "2099-11-19", "a", { startLocal: "08:00" })),
      "DELETE /v1/trips/t1/stops/s1": () => json(204),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    await fireEvent.press(await screen.findByRole("button", { name: "Edit Old Quarter walk" }));
    await fireEvent.press(screen.getByRole("button", { name: "Start: Any time" }));
    await turn("Hour", "decrement");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "PATCH /v1/trips/t1/stops/s1")?.body).toEqual({
        startLocal: "08:00",
        durationMin: 0,
        note: "",
      }),
    );

    await fireEvent.press(await screen.findByRole("button", { name: "Edit Old Quarter walk" }));
    await fireEvent.press(screen.getByRole("button", { name: "Remove this stop" }));
    expect(screen.getByText("Take Old Quarter walk off the plan?")).toBeTruthy();
    expect(calls.some((c) => c.key.startsWith("DELETE"))).toBe(false);
    await fireEvent.press(screen.getByRole("button", { name: "Remove this stop" }));
    await waitFor(() => expect(screen.queryByText("Old Quarter walk")).toBeNull());
  });

  it("keeps the place on a card when the answer gives only its ID", async () => {
    const bare = (date: string, order: string) => ({
      ...stop("s1", "", date, order),
      place: { placeId: "p1" },
    });
    let answer = bare("2099-11-19", "c");
    const calls = mockApi({
      ...base("owner", [
        stop("s1", "Hoan Kiem Lake", "2099-11-19", "a"),
        stop("s2", "Egg coffee", "2099-11-19", "b"),
      ]),
      "PATCH /v1/trips/t1/stops/s1": () => json(200, answer),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    await fireEvent(
      await screen.findByLabelText("Reorder Hoan Kiem Lake. Drag up or down."),
      "accessibilityAction",
      { nativeEvent: { actionName: "increment" } },
    );
    await waitFor(() => expect(calls.some((c) => c.key.startsWith("PATCH"))).toBe(true));
    await act(async () => {});

    answer = bare("2099-11-20", "a");
    await fireEvent.press(screen.getByRole("button", { name: "Edit Hoan Kiem Lake" }));
    await fireEvent.press(screen.getByRole("button", { name: /^Day 1: / }));
    await turn("Day", "increment");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByText("Egg coffee")).toBeNull());
    expect(screen.getByRole("button", { name: "Edit Hoan Kiem Lake" })).toBeTruthy();
  });

  it("reorders with the drag handle's accessibility action", async () => {
    const calls = mockApi({
      ...base("owner", [
        stop("s1", "First", "2099-11-19", "a"),
        stop("s2", "Second", "2099-11-19", "b"),
      ]),
      "PATCH /v1/trips/t1/stops/s1": () => json(200, stop("s1", "First", "2099-11-19", "c")),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    const handle = await screen.findByLabelText("Reorder First. Drag up or down.");
    await fireEvent(handle, "accessibilityAction", { nativeEvent: { actionName: "increment" } });
    await waitFor(() =>
      expect(calls.find((c) => c.key === "PATCH /v1/trips/t1/stops/s1")?.body).toEqual({
        date: "2099-11-19",
      }),
    );
  });

  it("is read-only for viewers", async () => {
    mockApi(base("viewer", [stop("s1", "Old Quarter walk", "2099-11-19", "a")]));
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    expect(await screen.findByText("Old Quarter walk")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a stop" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
    expect(screen.queryByLabelText(/^Reorder/)).toBeNull();
  });

  it("asks for dates on a trip without fixed days", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner", { flexible: { days: 3 } })),
      "GET /v1/trips/t1/stops": () => json(200, { stops: [] }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    expect(await screen.findByText("Set dates for this trip to plan it day by day.")).toBeTruthy();
  });

  it("sets the day, the place in it and the length in one save, and follows the stop", async () => {
    const calls = mockApi({
      ...base("owner", [
        stop("s1", "First", "2099-11-19", "a", { startLocal: "14:37", durationMin: 47 }),
        stop("s2", "Second", "2099-11-19", "b"),
        stop("s3", "Third", "2099-11-20", "a"),
      ]),
      "PATCH /v1/trips/t1/stops/s1": () => json(200, stop("s1", "First", "2099-11-20", "0")),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    await fireEvent.press(await screen.findByRole("button", { name: "Edit First" }));

    expect(screen.getByRole("button", { name: "Order: First" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: /^Day 1: / }));
    await turn("Day", "increment");
    await fireEvent.press(screen.getByRole("button", { name: "Order: After Third" }));
    await turn("Order", "decrement");
    await fireEvent.press(screen.getByRole("button", { name: "Stay for: 47 min" }));
    await turn("Hours there", "increment");
    expect(screen.getByRole("button", { name: "Stay for: 1 h 47 min" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Third")).toBeTruthy();
    expect(screen.queryByText("Second")).toBeNull();
    expect(calls.find((c) => c.key === "PATCH /v1/trips/t1/stops/s1")?.body).toEqual({
      startLocal: "14:37",
      durationMin: 107,
      note: "",
      date: "2099-11-20",
      beforeStopId: "s3",
    });
  });

  it("puts a dragged stop back if the server says no", async () => {
    mockApi({
      ...base("owner", [
        stop("s1", "First", "2099-11-19", "a"),
        stop("s2", "Second", "2099-11-19", "b"),
      ]),
      "PATCH /v1/trips/t1/stops/s1": () => json(500, { code: "internal", message: "x" }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    const names = () =>
      screen
        .getAllByRole("button", { name: /^Edit (First|Second)$/ })
        .map((b) => b.props.accessibilityLabel);
    const handle = await screen.findByLabelText("Reorder First. Drag up or down.");
    await fireEvent(handle, "accessibilityAction", { nativeEvent: { actionName: "increment" } });
    expect(await screen.findByText("Something went wrong. Try again.")).toBeTruthy();
    expect(names()).toEqual(["Edit First", "Edit Second"]);
  });
});
