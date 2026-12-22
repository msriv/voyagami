import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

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
  mockStore.set("voyagami.tour", "done");
});

const tokyo = { name: "Tokyo", countryCode: "JP", timeZone: "Asia/Tokyo" };
const takayama = {
  name: "Takayama",
  countryCode: "JP",
  timeZone: "Asia/Tokyo",
  lat: 36.1,
  lng: 137.3,
};

function api(role = "owner", more: Parameters<typeof mockApi>[0] = {}) {
  let trip: object = {
    id: "t1",
    title: "Japan ride",
    ownerId: "u1",
    destinations: [tokyo],
    dates: { flexible: { days: 7 } },
    timeZone: "Asia/Tokyo",
    settlementCurrency: "JPY",
    status: "planned",
    role,
  };
  return mockApi({
    "GET /v1/me": () => json(200, { id: "u1" }),
    "GET /v1/trips/t1": () => json(200, trip),
    "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
    "GET /v1/destinations/search": () =>
      json(200, {
        destinations: [{ destination: takayama, area: "Japan", severalTimeZones: false }],
      }),
    "PATCH /v1/trips/t1": async (r) => {
      trip = { ...trip, ...((await r.clone().json()) as object) };
      return json(200, trip);
    },
    ...more,
  });
}
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole("button", { name }));
const sent = (calls: { key: string; body: unknown }[]) =>
  calls.filter((c) => c.key === "PATCH /v1/trips/t1").map((c) => c.body);

const suggest = (name: string, countryCode = "JP") => ({
  destination: { name, countryCode, timeZone: "Asia/Tokyo", lat: 35, lng: 139 },
});
const suggested = () =>
  screen
    .getAllByRole("button")
    .map((b) => String(b.props.accessibilityLabel))
    .filter((l) => ["Kyoto", "Osaka", "Hakodate", "Hanoi"].includes(l));

describe("Trip places", () => {
  it("suggests what goes with the places picked, and nothing from other countries", async () => {
    const calls = api("owner", {
      "GET /v1/trips/t1/stops": () => json(200, { stops: [] }),
      "POST /v1/destinations/suggestions": async (r) => {
        const { destinations } = (await r.clone().json()) as { destinations: { name: string }[] };
        const names = destinations.map((d) => d.name).join("+");
        const lists: Record<string, object[]> = {
          Tokyo: [suggest("Kyoto"), suggest("Hokkaido"), suggest("Osaka")],
          "Tokyo+Hokkaido": [suggest("Hakodate"), suggest("Kyoto")],
        };
        return json(200, { suggestions: lists[names] ?? [] });
      },
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/places" });
    expect(await screen.findByText(/on the same trip/)).toBeTruthy();
    await press("Hokkaido");
    await screen.findByRole("button", { name: "Hakodate" });
    expect(suggested()).toEqual(["Hakodate", "Kyoto"]);
    expect(screen.getByText(/on the way between them/)).toBeTruthy();
    expect(screen.getByText(/Wikivoyage/)).toBeTruthy();
    expect(calls.find((c) => c.key === "POST /v1/destinations/suggestions")?.body).toEqual({
      destinations: [tokyo],
      gaps: [],
    });

    await press("Remove Hokkaido");
    await waitFor(() => expect(suggested()).toEqual(["Kyoto", "Osaka"]));
    await press("Remove Tokyo");
    expect(suggested()).toContain("Hanoi"); // nothing picked, so the start list is back
  });

  it("tells the server which days are empty, and where the plan is around them", async () => {
    const calls = api("owner", {
      "GET /v1/trips/t1": () =>
        json(200, {
          id: "t1",
          title: "Japan ride",
          destinations: [tokyo],
          dates: { start: "2027-03-01", end: "2027-03-06" },
          timeZone: "Asia/Tokyo",
          role: "owner",
        }),
      "GET /v1/trips/t1/stops": () =>
        json(200, {
          stops: [
            {
              id: "b",
              date: "2027-03-04",
              order: "a",
              place: { name: "Kinkaku-ji", lat: 35, lng: 135.7 },
            },
            {
              id: "a",
              date: "2027-03-01",
              order: "a",
              place: { name: "Sensō-ji", lat: 35.7, lng: 139.8 },
            },
          ],
        }),
      "POST /v1/destinations/suggestions": () => json(200, { suggestions: [suggest("Osaka")] }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/places" });
    expect(await screen.findByText(/empty days in your plan/)).toBeTruthy();
    const kyoto = { lat: 35, lng: 135.7 };
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/destinations/suggestions")?.body).toMatchObject({
        gaps: [
          { from: { lat: 35.7, lng: 139.8 }, to: kyoto },
          { from: kyoto, to: kyoto },
        ],
      }),
    );
  });

  it("falls back to places in the same country when there is no answer", async () => {
    api(); // the suggestions route answers 404
    await renderRouter(routes, { initialUrl: "/trips/t1/places" });
    await screen.findByRole("button", { name: "Kyoto" });
    expect(suggested()).toEqual(["Kyoto"]);
    expect(screen.queryByText(/Wikivoyage/)).toBeNull();
  });

  it("adds a found place from the trip page, and shows it on the way back", async () => {
    const calls = api();
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await press("Change places. Now Tokyo");
    await fireEvent.changeText(await screen.findByLabelText("Add a stop"), "Taka");
    await press(/^Takayama/);
    await press("Save places");
    expect(
      await screen.findByRole("button", { name: "Change places. Now Tokyo, Takayama" }),
    ).toBeTruthy();
    // Both are on the trip's clock, so that is left alone.
    expect(sent(calls)).toEqual([{ destinations: [tokyo, takayama] }]);
  });

  it("opens from the menu, needs one place, and moves the clock when no place is on it", async () => {
    const calls = api();
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await press("Trip menu");
    await press(/^Change places, Tokyo/);
    await press("Remove Tokyo");
    await press("Save places");
    expect(await screen.findByText("Add at least one stop.")).toBeTruthy();
    expect(sent(calls)).toEqual([]);
    await press("Hanoi");
    expect(screen.getByText("Times on this trip are Hanoi time.")).toBeTruthy();
    await press("Save places");
    await waitFor(() =>
      expect(sent(calls)).toEqual([
        {
          destinations: [expect.objectContaining({ name: "Hanoi" })],
          timeZone: "Asia/Ho_Chi_Minh",
        },
      ]),
    );
  });

  it("offers to take the change back, and leaves what the crew did meanwhile", async () => {
    const calls = api();
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await press("Change places. Now Tokyo");
    await fireEvent.changeText(await screen.findByLabelText("Add a stop"), "Taka");
    await press("Takayama, Japan");
    await press("Save places");
    expect(await screen.findByText("Takayama added")).toBeTruthy();
    await press("Undo");
    expect(await screen.findByText("Takayama taken off again")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Change places. Now Tokyo" })).toBeTruthy();
    expect(sent(calls)).toEqual([{ destinations: [tokyo, takayama] }, { destinations: [tokyo] }]);
  });

  it("is not for viewers", async () => {
    api("viewer");
    await renderRouter(routes, { initialUrl: "/trips/t1/places" });
    expect(
      await screen.findByText("Only the owner and editors can change this trip."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save places" })).toBeNull();
  });
});
