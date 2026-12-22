import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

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

const url = "/trips/t1/add-place?date=2099-11-19";
const created = {
  id: "n1",
  tripId: "t1",
  date: "2099-11-19",
  order: "a",
  place: { name: "Pho Thin" },
  timeZone: "Asia/Ho_Chi_Minh",
};

const trip = {
  id: "t1",
  title: "Hanoi food week",
  ownerId: "u1",
  destinations: [{ name: "Hanoi", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh" }],
  dates: { start: "2099-11-18", end: "2099-11-21" },
  timeZone: "Asia/Ho_Chi_Minh",
  settlementCurrency: "VND",
  status: "planned",
  role: "owner",
};
const pho = { name: "Pho 10", address: "10 Ly Quoc Su", lat: 21.03, lng: 105.85, category: "food" };
const base = (results: object[] = [pho]) => ({
  "GET /v1/me": () => json(200, { id: "u1" }),
  "GET /v1/trips/t1": () => json(200, trip),
  "GET /v1/trips/t1/stops": () => json(200, { stops: [] }),
  "GET /v1/places/search": () => json(200, { results }),
  "POST /v1/trips/t1/stops": () => json(201, created),
});
type Calls = ReturnType<typeof mockApi>;
const sent = (calls: Calls) =>
  calls.filter((c) => c.key === "POST /v1/trips/t1/stops").map((c) => c.body);
const search = async (text: string) =>
  fireEvent.changeText(
    await screen.findByLabelText("Search for a place or paste a map link"),
    text,
  );
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole("button", { name }));

describe("Add a place from the search", () => {
  it("asks for one thing first, then saves the picked place with its time and note", async () => {
    const calls = mockApi(base());
    await renderRouter(routes, { initialUrl: url });
    await search("pho");
    expect(await screen.findByText("Place data © OpenStreetMap contributors")).toBeTruthy();
    expect(screen.queryByLabelText("Place name")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add to itinerary" })).toBeNull();

    await press("Pho 10, Food · 10 Ly Quoc Su");
    expect(await screen.findByRole("button", { name: "Day 2: Nov 19" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Kind: Food" })).toBeTruthy();
    await press("Start: Any time");
    await fireEvent.changeText(screen.getByLabelText("Note (optional)"), "Cash only");
    await press("Add to itinerary");
    await waitFor(() =>
      expect(sent(calls)).toEqual([
        { date: "2099-11-19", place: pho, startLocal: "09:00", note: "Cash only" },
      ]),
    );
  });

  it("says which country a match is in, also for a place that is already in the address", async () => {
    const lake = { placeId: "osm-n1", name: "Hoan Kiem Lake", lat: 21.03, lng: 105.85 };
    mockApi(
      base([
        { ...lake, category: "sights", address: "Hanoi", countryCode: "VN" },
        { ...pho, name: "Pho Tokyo", address: "Shinjuku, Tokyo, Japan", countryCode: "JP" },
      ]),
    );
    await renderRouter(routes, { initialUrl: url });
    await search("pho");
    await press("Pho Tokyo, Food · Japan · Shinjuku, Tokyo");
    expect(await screen.findByText("Japan · Shinjuku, Tokyo")).toBeTruthy();
    await press("Back to the search");
    await press("Hoan Kiem Lake, Sights · Vietnam · Hanoi");
    expect(await screen.findByText("Vietnam · Hanoi")).toBeTruthy();
  });

  it("starts on a day of the trip when it is opened without one", async () => {
    const calls = mockApi(base());
    await renderRouter(routes, { initialUrl: "/trips/t1/add-place" });
    await search("pho");
    await press("Pho 10, Food · 10 Ly Quoc Su");
    await screen.findByRole("button", { name: "Day 1: Nov 18" });
    await press("Add to itinerary");
    await waitFor(() => expect(sent(calls)[0]).toMatchObject({ date: "2099-11-18" }));
  });

  it("keeps the link to our own place unless the person changes it", async () => {
    const ours = { placeId: "osm-n1", name: "Hoan Kiem Lake", lat: 21.03, lng: 105.85 };
    const calls = mockApi({
      ...base([ours]),
      "POST /v1/trips/t1/stops": () => json(500, { code: "internal", message: "x" }),
    });
    await renderRouter(routes, { initialUrl: url });
    await search("lake");
    await press("Hoan Kiem Lake");
    await press("Add to itinerary");
    await waitFor(() => expect(sent(calls)).toHaveLength(1));
    expect(sent(calls)[0]).toMatchObject({ place: { placeId: "osm-n1" } });
    expect(await screen.findByText("Something went wrong. Try again.")).toBeTruthy();

    await press("Change the name, address or pin");
    await fireEvent.changeText(screen.getByLabelText("Place name"), "Our meeting spot");
    await press("Add to itinerary");
    await waitFor(() => expect(sent(calls)).toHaveLength(2));
    expect(sent(calls)[1]).toMatchObject({ place: { name: "Our meeting spot", lat: 21.03 } });
  });

  it("goes back from the place to the results", async () => {
    mockApi(base());
    await renderRouter(routes, { initialUrl: url });
    await search("pho");
    await press("Pho 10, Food · 10 Ly Quoc Su");
    await press("Back to the search");
    expect(
      await screen.findByRole("button", { name: "Pho 10, Food · 10 Ly Quoc Su" }),
    ).toBeTruthy();
  });

  it("says when nothing is found, when search is down and when there is no connection", async () => {
    let answer = () => json(200, { results: [] });
    mockApi({ ...base(), "GET /v1/places/search": () => answer() });
    await renderRouter(routes, { initialUrl: url });
    await search("zzz");
    expect(await screen.findByText(/^Nothing found for "zzz"/)).toBeTruthy();
    answer = () => json(503, { code: "unavailable", message: "x" });
    await search("zzzz");
    expect(await screen.findByText(/^Search isn't available/)).toBeTruthy();
    answer = () => {
      throw new TypeError("Network request failed");
    };
    await search("zzzzz");
    expect(await screen.findByText(/^You're offline, so search/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Can't find it\? Add "zzzzz"/ })).toBeTruthy();
  });
});

describe("Add a place by hand", () => {
  it("takes the typed name, an address, a kind and a pin put on the map", async () => {
    const calls = mockApi(base([]));
    await renderRouter(routes, { initialUrl: url });
    await search("Pho Thin");
    await press(/^Can't find it/);
    expect(screen.getByLabelText("Place name").props.value).toBe("Pho Thin");
    await fireEvent.changeText(screen.getByLabelText("Address (optional)"), "13 Lo Duc");
    await press("Kind: Not set");
    await turn("Kind");
    await press(/^Put a pin on the map/);
    await fireEvent(await screen.findByTestId("map"), "regionChangeComplete", {
      latitude: 21.0155,
      longitude: 105.8571,
    });
    await press("Put the pin here");
    await press("Add to itinerary");
    await waitFor(() =>
      expect(sent(calls)).toEqual([
        {
          date: "2099-11-19",
          place: {
            name: "Pho Thin",
            lat: 21.0155,
            lng: 105.8571,
            address: "13 Lo Duc",
            category: "food",
          },
        },
      ]),
    );
  });

  it("works without a pin, but not without a name", async () => {
    const calls = mockApi(base([]));
    await renderRouter(routes, { initialUrl: url });
    await search("Pho Thin");
    await press(/^Can't find it/);
    await fireEvent.changeText(screen.getByLabelText("Place name"), " ");
    await press("Add to itinerary");
    expect(await screen.findByText("Enter a place name.")).toBeTruthy();
    expect(sent(calls)).toEqual([]);
    await fireEvent.changeText(screen.getByLabelText("Place name"), "Pho Thin");
    await press("Add to itinerary");
    await waitFor(() =>
      expect(sent(calls)[0]).toMatchObject({ place: { name: "Pho Thin", lat: 0, lng: 0 } }),
    );
  });
});

describe("Paste into the search", () => {
  it("reads the place out of what a map app shares", async () => {
    const calls = mockApi({
      ...base(),
      "POST /v1/places/resolve": () =>
        json(200, { name: "Hoan Kiem Lake", lat: 21.02, lng: 105.8 }),
    });
    await renderRouter(routes, { initialUrl: url });
    await search("Hoan Kiem Lake\nhttps://maps.app.goo.gl/x");
    expect(await screen.findByRole("button", { name: "Add to itinerary" })).toBeTruthy();
    expect(screen.getByText("Hoan Kiem Lake")).toBeTruthy();
    expect(calls.find((c) => c.key === "POST /v1/places/resolve")?.body).toEqual({
      url: "https://maps.app.goo.gl/x",
    });
    expect(calls.some((c) => c.key === "GET /v1/places/search")).toBe(false);
  });

  it("says so when the link has no place, and offers to add it by hand", async () => {
    mockApi({
      ...base(),
      "POST /v1/places/resolve": () => json(404, { code: "not_found", message: "x" }),
    });
    await renderRouter(routes, { initialUrl: url });
    await search("https://example.com");
    expect(await screen.findByText(/couldn't find a place in that link/)).toBeTruthy();
    await press(/^Add the place yourself/);
    expect(screen.getByLabelText("Place name").props.value).toBe("");
  });

  it("takes coordinates as the pin", async () => {
    const calls = mockApi(base());
    await renderRouter(routes, { initialUrl: url });
    await search("21.0155, 105.8571");
    await press(/^Use this spot on the map/);
    await fireEvent.changeText(screen.getByLabelText("Place name"), "Pho Thin");
    await press("Add to itinerary");
    await waitFor(() =>
      expect(sent(calls)[0]).toMatchObject({ place: { lat: 21.0155, lng: 105.8571 } }),
    );
  });
});

describe("Places saved for later", () => {
  const lake = {
    id: "s9",
    place: { placeId: "pl1", name: "Hoan Kiem Lake", lat: 21.02, lng: 105.85, category: "sights" },
    note: "At dawn",
    savedBy: "u2",
    savedAt: "2099-01-01T00:00:00Z",
  };

  it("keeps a found place without a day", async () => {
    const calls = mockApi({ ...base(), "POST /v1/trips/t1/saved": () => json(201, lake) });
    await renderRouter(routes, { initialUrl: url });
    await search("pho");
    await press("Pho 10, Food · 10 Ly Quoc Su");
    await press("Save for later");
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/trips/t1/saved")?.body).toEqual({
        place: {
          name: "Pho 10",
          address: "10 Ly Quoc Su",
          lat: 21.03,
          lng: 105.85,
          category: "food",
        },
      }),
    );
    expect(sent(calls)).toEqual([]);
  });

  it("puts a saved place on a day from the trip page and takes it off the list", async () => {
    const calls = mockApi({
      ...base(),
      "GET /v1/trips/t1/saved": () => json(200, { places: [lake] }),
      "DELETE /v1/trips/t1/saved/s9": () => json(204),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await press("Put Hoan Kiem Lake on a day");
    expect(await screen.findByDisplayValue("At dawn")).toBeTruthy();
    await press("Add to itinerary");
    await waitFor(() =>
      expect(calls.some((c) => c.key === "DELETE /v1/trips/t1/saved/s9")).toBe(true),
    );
    expect(sent(calls)).toEqual([
      { date: "2099-11-18", place: { placeId: "pl1" }, note: "At dawn" },
    ]);
  });
});
