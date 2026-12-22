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

const place = (name: string, countryCode: string, lat: number, lng: number) => ({
  name,
  countryCode,
  lat,
  lng,
});
const temple = place("Senso-ji", "JP", 35.71, 139.8);
const lake = place("Hoan Kiem Lake", "VN", 21.03, 105.85);
type Stop = { id: string; date: string; place: object; note?: string };
const stop = (id: string, date: string, p: object, extra: object = {}): Stop => ({
  id,
  date,
  place: p,
  ...{ tripId: "t1", order: id, timeZone: "Asia/Tokyo", ...extra },
});

/** A trip to Japan whose plan the calls really change. */
function japan({
  stops = [stop("a", "2099-03-10", temple)],
  role = "owner",
  destinations = [{ name: "Tokyo", countryCode: "JP", timeZone: "Asia/Tokyo" }],
  more = {},
}: {
  stops?: Stop[];
  role?: string;
  destinations?: object[];
  more?: Parameters<typeof mockApi>[0];
} = {}) {
  const plan = { stops };
  const calls = mockApi({
    "GET /v1/me": () => json(200, { id: "u1" }),
    "GET /v1/trips/t1": () =>
      json(200, {
        id: "t1",
        title: "Japan ride",
        ownerId: "u1",
        destinations,
        dates: { start: "2099-03-10", end: "2099-03-13" },
        timeZone: "Asia/Tokyo",
        settlementCurrency: "JPY",
        status: "planned",
        role,
      }),
    "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
    "GET /v1/trips/t1/bookings": () => json(200, { bookings: [] }),
    "GET /v1/trips/t1/stops": () => json(200, { stops: plan.stops }),
    "GET /v1/places/search": () => json(200, { results: [lake] }),
    "POST /v1/trips/t1/stops": async (r) => {
      const { date } = (await r.clone().json()) as { date: string };
      const made = stop("n1", date, lake);
      plan.stops = [...plan.stops, made];
      return json(201, made);
    },
    "DELETE /v1/trips/t1/stops/n1": () => {
      plan.stops = plan.stops.filter((s) => s.id !== "n1");
      return json(204);
    },
    ...more,
  });
  return { plan, calls };
}
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole("button", { name }));
const count = (calls: { key: string }[], key: string) => calls.filter((c) => c.key === key).length;

async function addTheLake(day = "2099-03-12") {
  await renderRouter(routes, { initialUrl: `/trips/t1/itinerary?date=${day}` });
  await press("Add a stop");
  await fireEvent.changeText(
    await screen.findByLabelText("Search for a place or paste a map link"),
    "hoan kiem",
  );
  await press("Hoan Kiem Lake, Vietnam");
  await press("Add to itinerary");
  expect(await screen.findByText("Hoan Kiem Lake added")).toBeTruthy();
}

describe("The countries on the trip page", () => {
  it("follow the plan, and the days say where each one starts", async () => {
    japan({ stops: [stop("a", "2099-03-10", temple), stop("b", "2099-03-12", lake)] });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByText(/^JAPAN · VIETNAM/)).toBeTruthy();
    expect(screen.getByLabelText("Day 1, Mar 10. Starts here: Japan")).toBeTruthy();
    expect(screen.getByLabelText("Day 2, Mar 11")).toBeTruthy();
    expect(screen.getByLabelText("Day 3, Mar 12. Starts here: Vietnam")).toBeTruthy();
  });

  it("stay off the days when there is only one", async () => {
    japan();
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByText(/^JAPAN/)).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText("Day 1, Mar 10")).toBeTruthy());
  });

  it("are counted after the first few, but read out in full for places", async () => {
    const cities = [
      ["Tokyo", "JP"],
      ["Hanoi", "VN"],
      ["Bangkok", "TH"],
      ["Paris", "FR"],
      ["Lisbon", "PT"],
      ["Rome", "IT"],
    ].map(([name, countryCode]) => ({ name, countryCode, timeZone: "Asia/Tokyo" }));
    japan({ destinations: cities });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByText(/^JAPAN · VIETNAM · THAILAND · FRANCE AND 2 MORE/)).toBeTruthy();
    expect(screen.getByText("Tokyo, Hanoi, Bangkok, Paris and 2 more")).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Change places. Now Tokyo, Hanoi, Bangkok, Paris, Lisbon, Rome",
      }),
    ).toBeTruthy();
  });
});

describe("Undo after adding a place", () => {
  it("takes the stop off again", async () => {
    const { calls } = japan();
    await addTheLake();
    expect(screen.getByLabelText("Day 3, Mar 12. Starts here: Vietnam")).toBeTruthy();
    await press("Undo");
    expect(await screen.findByText("Hoan Kiem Lake taken off again")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    await waitFor(() => expect(screen.getByLabelText("Day 3, Mar 12")).toBeTruthy());
    expect(count(calls, "DELETE /v1/trips/t1/stops/n1")).toBe(1);
  });

  it("leaves a stop that the crew changed since", async () => {
    const { plan, calls } = japan();
    await addTheLake();
    plan.stops = plan.stops.map((s) => (s.id === "n1" ? { ...s, note: "Meet at 9" } : s));
    await press("Undo");
    expect(await screen.findByText(/^Someone has changed it since/)).toBeTruthy();
    expect(count(calls, "DELETE /v1/trips/t1/stops/n1")).toBe(0);
  });

  it("stays, with its reason, when there is no connection", async () => {
    let online = false;
    const { calls } = japan({
      more: {
        "DELETE /v1/trips/t1/stops/n1": () => {
          if (!online) throw new TypeError("Network request failed");
          return json(204);
        },
      },
    });
    await addTheLake();
    await press("Undo");
    expect(await screen.findByText(/^You're offline, so nothing changed/)).toBeTruthy();
    online = true;
    await press("Undo");
    expect(await screen.findByText("Hoan Kiem Lake taken off again")).toBeTruthy();
    expect(count(calls, "DELETE /v1/trips/t1/stops/n1")).toBe(2);
  });
});

describe("A day whose places are far apart", () => {
  const far = [stop("a", "2099-03-12", temple), stop("b", "2099-03-12", lake)];
  const note = "Day 3 has Senso-ji (Japan) and Hoan Kiem Lake (Vietnam), which are a flight apart.";
  const url = "/trips/t1/itinerary?date=2099-03-12";

  it("says so, to viewers too, and not on other days", async () => {
    japan({ stops: far, role: "viewer" });
    await renderRouter(routes, { initialUrl: url });
    expect(await screen.findByText(note)).toBeTruthy();
    expect(screen.getByText(/^About 2,\d{3} mi apart$/)).toBeTruthy();
    await press(/^Day 1/);
    expect(screen.queryByText(/flight apart/)).toBeNull();
  });

  it("says nothing when a flight is booked that day", async () => {
    const { calls } = japan({
      stops: far,
      more: {
        "GET /v1/trips/t1/bookings": () =>
          json(200, {
            bookings: [
              { id: "f", kind: "flight", title: "NRT to HAN", startsAt: "2099-03-12T01:00:00Z" },
            ],
          }),
      },
    });
    await renderRouter(routes, { initialUrl: url });
    expect(await screen.findByText("Hoan Kiem Lake")).toBeTruthy();
    await waitFor(() => expect(count(calls, "GET /v1/trips/t1/bookings")).toBeGreaterThan(0));
    expect(screen.queryByText(note)).toBeNull();
  });
});
