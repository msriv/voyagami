import { fireEvent, renderRouter, screen } from "expo-router/testing-library";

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

const trip = (id: string, title: string, dates: object, status = "planned") => ({
  id,
  title,
  ownerId: "u1",
  destinations: [{ name: "Hanoi", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh" }],
  dates,
  timeZone: "Asia/Ho_Chi_Minh",
  settlementCurrency: "VND",
  status,
  role: "owner",
});

describe("Home", () => {
  it("shows the empty state with a way to plan a trip", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips": () => json(200, { trips: [] }),
    });
    await renderRouter(routes);
    expect(await screen.findByText("Your passport is empty. For now.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New trip" })).toBeTruthy();
  });

  it("shows the next trip big, others under Upcoming, and old ones in the passport", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips": () =>
        json(200, {
          trips: [
            trip("a", "Hanoi food week", { start: "2099-11-19", end: "2099-11-27" }),
            trip("b", "Weekend away", { flexible: { days: 3 } }),
            trip("c", "Old trip", { start: "2020-01-01", end: "2020-01-05" }),
            trip("d", "Archived", { start: "2099-02-01", end: "2099-02-02" }, "past"),
          ],
        }),
    });
    await renderRouter(routes);
    expect(await screen.findByText("Hanoi food week")).toBeTruthy();
    expect(screen.getByText("Upcoming")).toBeTruthy();
    expect(screen.getByText("Weekend away")).toBeTruthy();
    expect(screen.getByText("Your passport")).toBeTruthy();
    expect(screen.getByText("Old trip")).toBeTruthy();
    expect(screen.getByText("Archived")).toBeTruthy();
    expect(screen.getByText("3 days, dates not fixed", { exact: false })).toBeTruthy();
  });

  it("says who is going and how much is planned, and adds to the trip you pick", async () => {
    const stop = (id: string, date: string) => ({
      id,
      tripId: "a",
      date,
      order: id,
      place: { name: id },
      timeZone: "Asia/Ho_Chi_Minh",
    });
    const member = (uid: string, status: string) => ({
      uid,
      status,
      role: "editor",
      displayName: uid,
      avatarSeed: uid,
      joinedAt: "2099-01-01T00:00:00Z",
    });
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips": () =>
        json(200, {
          trips: [
            trip("a", "Hanoi food week", { start: "2099-11-19", end: "2099-11-27" }),
            trip("b", "Weekend away", { start: "2099-12-19", end: "2099-12-20" }),
          ],
        }),
      "GET /v1/trips/a": () =>
        json(200, trip("a", "Hanoi food week", { start: "2099-11-19", end: "2099-11-27" })),
      "GET /v1/trips/a/stops": () =>
        json(200, {
          // Two on one day count once, and one outside the dates does not count.
          stops: [
            stop("1", "2099-11-19"),
            stop("2", "2099-11-19"),
            stop("3", "2099-11-20"),
            stop("4", "2099-11-30"),
          ],
        }),
      "GET /v1/trips/a/members": () =>
        json(200, { members: [member("m", "active"), member("n", "active"), member("o", "left")] }),
    });
    await renderRouter(routes);
    expect(await screen.findByText("2 of 9 days planned")).toBeTruthy();
    expect(await screen.findByText(/2 travellers/)).toBeTruthy();
    expect(screen.getByText("2 trips on the go")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Quick add to Hanoi food week" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Weekend away" }));
    expect(screen.getByRole("button", { name: "Add a place to Weekend away" })).toBeTruthy();
  });

  it("offers a retry when trips cannot be loaded", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips": () => json(503, { code: "unavailable", message: "x" }),
    });
    await renderRouter(routes);
    expect(await screen.findByText("We couldn't load your trips.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
