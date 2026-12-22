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
});

const trip = (role: string, status = "planned") => ({
  id: "t1",
  title: "Hanoi food week",
  ownerId: "u1",
  destinations: [{ name: "Hanoi", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh" }],
  dates: { start: "2099-11-19", end: "2099-11-21" },
  timeZone: "Asia/Ho_Chi_Minh",
  settlementCurrency: "VND",
  status,
  role,
});

describe("Trip overview", () => {
  it("shows the trip, its days and the section buttons", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByText("Hanoi food week")).toBeTruthy();
    expect(screen.getByText("Your role: Owner")).toBeTruthy();
    expect(screen.getByLabelText("Everything is saved")).toBeTruthy();
    expect(screen.getAllByLabelText(/^Day \d/)).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Journal" })).toBeTruthy();
  });

  it("shows the next bookings as tickets and how far the checklist is", async () => {
    const booking = (id: string, kind: string, title: string, startsAt?: string) => ({
      id,
      kind,
      title,
      ...(startsAt ? { startsAt } : null),
    });
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      "GET /v1/trips/t1/tasks": () =>
        json(200, {
          tasks: [
            { id: "a", title: "Visa", done: true },
            { id: "b", title: "SIM", done: false },
          ],
        }),
      "GET /v1/trips/t1/bookings": () =>
        json(200, {
          bookings: [
            booking("1", "activity", "Cooking class"),
            booking("2", "stay", "Old Quarter stay", "2099-11-19T08:00:00Z"),
            booking("3", "train", "Night train", "2099-11-20T14:00:00Z"),
            booking("4", "flight", "Flight home", "2099-11-21T14:00:00Z"),
          ],
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByText("1 of 2 done")).toBeTruthy();
    const tickets = await screen.findAllByRole("button", {
      name: /^(Stay|Train|Flight|Activity),/,
    });
    expect(tickets.map((b) => b.props.accessibilityLabel)).toEqual([
      "Stay, Old Quarter stay, Nov 19",
      "Train, Night train, Nov 20",
      "Flight, Flight home, Nov 21",
    ]);
    expect(screen.getByRole("button", { name: "See all 4 bookings" })).toBeTruthy();
  });

  it("says when content is over the Free limit and read-only", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
      "GET /v1/trips/t1/entitlements": () =>
        json(200, {
          plan: "free",
          features: {
            files: { allowed: false, limit: 3, used: 5, needsPlus: true, readOnly: true },
          },
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByText(/over the Free limit/)).toBeTruthy();
  });

  it("suggests a Trip Pass that fits the dates, or says the pass covers the crew", async () => {
    const tripApi = (plan: string) => ({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
      "GET /v1/trips/t1/entitlements": () => json(200, { plan, features: {} }),
    });
    mockApi(tripApi("free"));
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(
      await screen.findByRole("button", { name: "A Weekend Trip Pass fits this trip. See plans" }),
    ).toBeTruthy();
  });

  it("says an active Trip Pass covers the whole crew", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
      "GET /v1/trips/t1/entitlements": () => json(200, { plan: "pass", features: {} }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByText(/Trip Pass active/)).toBeTruthy();
  });

  it("says who bought the Trip Pass and when it ends", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
      "GET /v1/trips/t1/members": () =>
        json(200, {
          members: [{ uid: "u2", role: "editor", status: "active", displayName: "Ben" }],
        }),
      "GET /v1/trips/t1/entitlements": () =>
        json(200, { plan: "pass", features: {}, pass: { boughtBy: "u2", endsOn: "2099-11-21" } }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByText(/Trip Pass from Ben/)).toBeTruthy();
    expect(screen.getByText(/Works until .*2099/)).toBeTruthy();
  });

  it("shows the crew and an Invite button to the owner only", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
      "GET /v1/trips/t1/members": () =>
        json(200, {
          members: [
            { uid: "u1", role: "owner", status: "active", displayName: "Asha" },
            { uid: "u2", role: "editor", status: "active", displayName: "Ben" },
          ],
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByRole("button", { name: "Crew: Asha, Ben" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Invite" })).toBeTruthy();
  });

  it("says when the trip cannot be found", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(404, { code: "not_found", message: "x" }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    expect(await screen.findByText("We couldn't find that trip.")).toBeTruthy();
  });

  it("lets an owner archive the trip", async () => {
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
      "PATCH /v1/trips/t1": () => json(200, trip("owner", "past")),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await fireEvent.press(await screen.findByRole("button", { name: "Trip menu" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Archive trip" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "PATCH /v1/trips/t1")?.body).toEqual({ status: "past" }),
    );
    await waitFor(() => screen.getByText("ARCHIVED", { includeHiddenElements: true }));
  });

  it("shows viewers a read-only menu", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u2" }),
      "GET /v1/trips/t1": () => json(200, trip("viewer")),
      "GET /v1/trips/t1/tasks": () => json(200, { tasks: [] }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await fireEvent.press(await screen.findByRole("button", { name: "Trip menu" }));
    expect(
      await screen.findByText("Only the owner and editors can change this trip."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Archive trip" })).toBeNull();
  });
});
