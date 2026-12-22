import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { inaccessibleControls } from "../test-utils/a11y";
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

const fixed = { start: "2099-11-03", end: "2099-11-10" };
const flexible = { flexible: { days: 7 } };
const stop = (id: string, name: string, date: string) => ({
  id,
  tripId: "t1",
  date,
  order: id,
  place: { name, lat: 35, lng: 139 },
  timeZone: "Asia/Tokyo",
});

/** An API that keeps the dates it is given, so going back shows them. */
function api(dates: object, { role = "owner", stops = [] as object[], more = {} } = {}) {
  let now = dates;
  return mockApi({
    "GET /v1/me": () => json(200, { id: "u1" }),
    "GET /v1/trips/t1": () =>
      json(200, {
        id: "t1",
        title: "Japan ride",
        ownerId: "u1",
        destinations: [{ name: "Tokyo", countryCode: "JP", timeZone: "Asia/Tokyo" }],
        dates: now,
        timeZone: "Asia/Tokyo",
        settlementCurrency: "JPY",
        status: "planned",
        role,
      }),
    "GET /v1/trips/t1/stops": () => json(200, { stops }),
    "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
    "PATCH /v1/trips/t1": async (r) => {
      now = ((await r.clone().json()) as { dates: object }).dates;
      return json(200, {});
    },
    ...more,
  });
}
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole("button", { name }));
const sent = (calls: { key: string; body: unknown }[], key = "PATCH /v1/trips/t1") =>
  calls.filter((c) => c.key === key).map((c) => c.body);

describe("Trip dates", () => {
  it("opens from the dates on the trip, and shows the new ones on the way back", async () => {
    const calls = api(fixed);
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await press(/^Change dates\. Now Nov 3 to Nov 10, 2099/);
    await press("Nov 5, 2099");
    await press("Save dates"); // only the first day is picked
    expect(await screen.findByText("Choose the first and last day.")).toBeTruthy();
    expect(sent(calls)).toEqual([]);
    expect(inaccessibleControls()).toEqual([]);
    await press("Nov 12, 2099");
    await press("Save dates");
    expect(await screen.findByRole("button", { name: /Now Nov 5 to Nov 12, 2099/ })).toBeTruthy();
    expect(sent(calls)).toEqual([{ dates: { start: "2099-11-05", end: "2099-11-12" } }]);
  });

  it("opens from the trip menu, and can go flexible", async () => {
    const calls = api(fixed, { stops: [stop("a", "Temple", "2099-11-04")] });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await press("Trip menu");
    await press(/^Change dates, Nov 3/);
    await press("Flexible");
    expect(screen.getByText(/^Your plan is kept/)).toBeTruthy();
    await press("One day more");
    await press("Save dates");
    await waitFor(() => expect(sent(calls)).toEqual([{ dates: { flexible: { days: 9 } } }]));
    expect(await screen.findByText(/dates not fixed · Set dates/)).toBeTruthy();
  });

  it("says what a move and a shorter trip do to the plan before saving", async () => {
    api(fixed, {
      stops: [stop("a", "Temple", "2099-11-04"), stop("b", "Mountain pass", "2099-11-10")],
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/dates" });
    await press("Nov 5, 2099");
    await press("Nov 12, 2099");
    expect(
      screen.getByText("Your plan moves with the trip: every stop goes 2 days later."),
    ).toBeTruthy();
    expect(screen.queryByText(/outside these dates/)).toBeNull();
    // Only shorter: the plan stays, and the last stop is left outside.
    await press("Nov 3, 2099");
    await press("Nov 6, 2099");
    expect(screen.queryByText(/moves with the trip/)).toBeNull();
    expect(screen.getByText("1 stop falls outside these dates:")).toBeTruthy();
    expect(screen.getByText("Mountain pass, Nov 10")).toBeTruthy();
  });

  it("is not for viewers", async () => {
    api(flexible, { role: "viewer" });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByText("7 days, dates not fixed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /dates/ })).toBeNull();
    await act(async () => {});
  });

  it("does not open the calendar for a viewer who gets there another way", async () => {
    api(flexible, { role: "viewer" });
    await renderRouter(routes, { initialUrl: "/trips/t1/dates" });
    expect(
      await screen.findByText("Only the owner and editors can change this trip."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save dates" })).toBeNull();
  });

  it("keeps the picked days when saving fails", async () => {
    api(fixed, { more: { "PATCH /v1/trips/t1": () => json(500, { code: "internal" }) } });
    await renderRouter(routes, { initialUrl: "/trips/t1/dates" });
    await press("Nov 5, 2099");
    await press("Nov 6, 2099");
    await press("Save dates");
    expect(await screen.findByText("Something went wrong. Try again.")).toBeTruthy();
    expect(screen.getByText("Nov 5 to Nov 6, 2 days")).toBeTruthy();
  });
});

describe("Screens that need dates", () => {
  const pickTwoDays = async () => {
    await press("Set dates");
    // The calendar opens on this month: days 1 and 2 are always there.
    const day = async (n: number) => {
      const found = await screen.findAllByRole("button", {
        name: new RegExp(`^\\w+ ${n}, \\d{4}$`),
      });
      for (const b of found.slice(0, 1)) await fireEvent.press(b);
    };
    await day(1);
    await day(2);
    await press("Save dates");
  };
  const first = `${new Date().toISOString().slice(0, 8)}01`;

  it("gets an itinerary its days", async () => {
    api(flexible);
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    await pickTwoDays();
    expect(await screen.findAllByRole("button", { name: /^Day \d/ })).toHaveLength(2);
  });

  it("gets the journal its days", async () => {
    api(flexible, { more: { "GET /v1/trips/t1/journal": () => json(200, { entries: [] }) } });
    await renderRouter(routes, { initialUrl: "/trips/t1/journal" });
    await pickTwoDays();
    expect(await screen.findAllByRole("button", { name: /^Day \d/ })).toHaveLength(2);
  });

  it("goes on adding the thing to do once there are dates", async () => {
    const calls = api(flexible, {
      more: {
        "GET /v1/trips/t1/experiences": () =>
          json(200, {
            items: [{ placeId: "p1", name: "Puppet show", distanceMeters: 800, links: [] }],
          }),
        "POST /v1/trips/t1/stops": () => json(201, { id: "s1" }),
      },
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/experiences" });
    await press("Add Puppet show to itinerary");
    await press("Add to day 1");
    expect(await screen.findByText("Add dates to your trip first.")).toBeTruthy();
    await pickTwoDays();
    expect(await screen.findByText("Added Puppet show to your trip.")).toBeTruthy();
    expect(sent(calls, "POST /v1/trips/t1/stops")).toEqual([
      { date: first, place: { placeId: "p1" } },
    ]);
    expect(screen.queryByRole("button", { name: "Set dates" })).toBeNull();
  });

  it("offers the day of a new place once there are dates", async () => {
    api(flexible, {
      more: {
        "GET /v1/trips/t1/saved": () =>
          json(200, {
            places: [{ id: "x", place: { name: "Ramen bar", lat: 35, lng: 139 }, savedBy: "u1" }],
          }),
      },
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/add-place?saved=x" });
    await pickTwoDays();
    expect(await screen.findByRole("button", { name: /^Day 1: / })).toBeTruthy();
  });
});

describe("Days outside the trip's dates", () => {
  it("keeps a stop in reach, and moves it to a day of the trip", async () => {
    const out = stop("b", "Mountain pass", "2099-11-14");
    const calls = api(fixed, {
      stops: [stop("a", "Temple", "2099-11-03"), out],
      more: {
        "PATCH /v1/trips/t1/stops/b": () => json(200, { ...out, date: "2099-11-03" }),
      },
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    await press("Nov 14, outside your trip dates");
    expect(screen.getByText(/^Outside your trip dates/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a stop" })).toBeNull();
    await press("Edit Mountain pass");
    await press("Day: Nov 14");
    await press("Save");
    await waitFor(() =>
      expect(sent(calls, "PATCH /v1/trips/t1/stops/b")[0]).toMatchObject({ date: "2099-11-03" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /outside your trip dates/ })).toBeNull(),
    );
  });

  it("keeps the plan of a trip whose dates are no longer fixed", async () => {
    api({ ...flexible, planStart: "2099-11-03" }, { stops: [stop("a", "Temple", "2099-11-04")] });
    await renderRouter(routes, { initialUrl: "/trips/t1/itinerary" });
    expect(await screen.findByText("Temple")).toBeTruthy();
    expect(screen.getByText(/^This trip has no fixed dates\. Your plan is kept/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Set dates" })).toBeTruthy();
  });

  it("keeps a journal page in reach", async () => {
    api(fixed, {
      more: {
        "GET /v1/trips/t1/journal": () =>
          json(200, {
            entries: [
              {
                date: "2099-11-14",
                authorUid: "u1",
                visibility: "crew",
                text: "Rain all day",
                photos: [],
                stopIds: [],
              },
            ],
          }),
      },
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/journal" });
    await press("Nov 14, outside your trip dates");
    expect(await screen.findByDisplayValue("Rain all day")).toBeTruthy();
  });
});
