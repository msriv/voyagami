import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { timeIn, todayIn } from "../src/trips/money";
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
const mockPermission = jest.fn();
jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: () => mockPermission(),
  getCurrentPositionAsync: jest.fn(() =>
    Promise.resolve({ coords: { latitude: 21.03, longitude: 105.85, accuracy: 12.4 } }),
  ),
  watchPositionAsync: jest.fn(() => Promise.resolve({ remove: jest.fn() })),
}));

beforeEach(() => {
  mockStore.clear();
  mockStore.set("voyagami.accessToken", "a");
  mockStore.set("voyagami.refreshToken", "r");
  mockStore.set("voyagami.onboarded", "1");
  mockPermission.mockResolvedValue({ granted: true });
});

const soon = () => new Date(Date.now() + 3_600_000).toISOString();

const meet = (over: object = {}) => ({
  id: "m1",
  name: "Hoan Kiem lake",
  place: { name: "Hoan Kiem lake" },
  createdBy: "u1",
  confirmedBy: ["u2"],
  iAmComing: false,
  endsAt: soon(),
  status: "active",
  ...over,
});

const base = (locations: object[] = [], meets: object[] = []) => ({
  "GET /v1/me": () => json(200, { id: "u1" }),
  "GET /v1/trips/t1": () =>
    json(200, {
      id: "t1",
      title: "Hanoi food week",
      ownerId: "u1",
      destinations: [{ name: "Hanoi", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh" }],
      dates: {},
      timeZone: "Asia/Ho_Chi_Minh",
      settlementCurrency: "VND",
      status: "planned",
      role: "owner",
    }),
  "GET /v1/trips/t1/members": () =>
    json(200, {
      members: [
        { uid: "u1", role: "owner", status: "active", displayName: "Asha" },
        { uid: "u2", role: "editor", status: "active", displayName: "Ben" },
      ],
    }),
  "GET /v1/trips/t1/locations": () => json(200, { locations }),
  "GET /v1/trips/t1/meet-points": () => json(200, { meetPoints: meets }),
});

describe("Live", () => {
  it("says which day it is and how long until the next stop", async () => {
    const zone = "Asia/Ho_Chi_Minh";
    const now = new Date();
    const today = todayIn(zone, now);
    const day = (n: number) =>
      new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10);
    // 90 minutes on, unless that is tomorrow, when the last minute of the day will do.
    const later = new Date(now.getTime() + 90 * 60_000);
    const start = todayIn(zone, later) === today ? timeIn(zone, later) : "23:59";
    const calls = base();
    mockApi({
      ...calls,
      "GET /v1/trips/t1": async () => {
        const trip = (await calls["GET /v1/trips/t1"]().json()) as object;
        return json(200, { ...trip, dates: { start: day(-1), end: day(7) } });
      },
      "GET /v1/trips/t1/stops": () =>
        json(200, {
          stops: [
            { id: "s1", place: { name: "Breakfast" }, startLocal: "00:00", order: "a" },
            { id: "s2", place: { name: "Temple" }, startLocal: start, order: "b" },
          ].map((s) => ({ ...s, tripId: "t1", date: today, timeZone: zone })),
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/live" });
    expect(await screen.findByText("Live · Day 2 of 9")).toBeTruthy();
    expect(screen.getByText(/^(Temple in|Next, Temple)/)).toBeTruthy();
  });

  it("shares for an hour after permission, rounding accuracy", async () => {
    const calls = mockApi({
      ...base(),
      "PUT /v1/trips/t1/locations/me": () => json(200, {}),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/live" });
    await fireEvent.press(await screen.findByRole("button", { name: "Share for 1 hour" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "PUT /v1/trips/t1/locations/me")?.body).toEqual({
        lat: 21.03,
        lng: 105.85,
        accuracyM: 12,
        durationMinutes: 60,
      }),
    );
  });

  it("does not send a location when permission is refused", async () => {
    mockPermission.mockResolvedValue({ granted: false });
    const calls = mockApi(base());
    await renderRouter(routes, { initialUrl: "/trips/t1/live" });
    await fireEvent.press(await screen.findByRole("button", { name: "Share for 1 hour" }));
    expect(await screen.findByText(/Allow location in your phone settings/)).toBeTruthy();
    expect(calls.some((c) => c.key.startsWith("PUT"))).toBe(false);
  });

  it("shows a stop button while sharing, and who else is sharing", async () => {
    const calls = mockApi({
      ...base([
        { uid: "u1", lat: 1, lng: 2, accuracyM: 5, updatedAt: soon(), endsAt: soon() },
        { uid: "u2", lat: 1, lng: 2, accuracyM: 5, updatedAt: soon(), endsAt: soon() },
      ]),
      "DELETE /v1/trips/t1/locations/me": () => json(204, undefined),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/live" });
    expect(await screen.findByText("Ben")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Stop sharing" }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === "DELETE /v1/trips/t1/locations/me")).toBe(true),
    );
  });

  it("says you are coming to a meet point", async () => {
    const calls = mockApi({
      ...base([], [meet()]),
      "PUT /v1/trips/t1/meet-points/m1/confirmation": () => json(204, undefined),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/live" });
    expect(await screen.findByText("1 coming")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "I'm coming" }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === "PUT /v1/trips/t1/meet-points/m1/confirmation")).toBe(
        true,
      ),
    );
  });

  it("sets a meet point at a place it found", async () => {
    const calls = mockApi({
      ...base(),
      "GET /v1/places/search": () =>
        json(200, {
          results: [{ name: "Hoan Kiem Lake", address: "Hanoi, Vietnam", lat: 21.03, lng: 105.85 }],
        }),
      "POST /v1/trips/t1/meet-points": () => json(201, meet()),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/live" });
    await fireEvent.press(await screen.findByRole("button", { name: "Set a meet point" }));
    await fireEvent.changeText(screen.getByLabelText("Where do you want to meet?"), "hoan");
    await fireEvent.press(await screen.findByRole("button", { name: /^Hoan Kiem Lake/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Add meet point" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/trips/t1/meet-points")?.body).toEqual({
        name: "Hoan Kiem Lake",
        place: { name: "Hoan Kiem Lake", address: "Hanoi, Vietnam", lat: 21.03, lng: 105.85 },
      }),
    );
  });

  it("tells the crew in the chat how late you are, once you pick", async () => {
    const calls = mockApi({
      ...base(),
      "POST /v1/trips/t1/comments": () => json(201, {}),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/live" });
    await fireEvent.press(await screen.findByRole("button", { name: "Running late" }));
    expect(calls.some((c) => c.key === "POST /v1/trips/t1/comments")).toBe(false);
    await fireEvent.press(screen.getByRole("button", { name: "20 min" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/trips/t1/comments")?.body).toEqual({
        targetType: "trip",
        targetId: "t1",
        body: "I'm running about 20 minutes late.",
      }),
    );
  });

  it("proposes a meet point", async () => {
    const calls = mockApi({
      ...base(),
      "POST /v1/trips/t1/meet-points": () => json(201, meet()),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/live" });
    await fireEvent.press(await screen.findByRole("button", { name: "Set a meet point" }));
    await fireEvent.changeText(
      screen.getByLabelText("Where do you want to meet?"),
      "Hoan Kiem lake",
    );
    await fireEvent.press(screen.getByRole("button", { name: "Add meet point" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/trips/t1/meet-points")?.body).toEqual({
        name: "Hoan Kiem lake",
        place: { name: "Hoan Kiem lake" },
      }),
    );
  });
});
