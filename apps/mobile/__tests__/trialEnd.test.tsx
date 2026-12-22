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
jest.mock("../src/plans/prices", () => ({
  usePlanPrices: () => ({}),
  PlanPricesProvider: ({ children }: { children: unknown }) => children,
}));

beforeEach(() => {
  mockStore.clear();
  mockStore.set("voyagami.accessToken", "a");
  mockStore.set("voyagami.refreshToken", "r");
  mockStore.set("voyagami.onboarded", "1");
});

const decision = (limit: number, used = 0) => ({
  allowed: used < limit || limit === -1,
  limit,
  used,
  needsPlus: false,
  readOnly: false,
});

const freeLimits = () =>
  json(200, {
    plan: "free",
    features: {
      upcomingTrips: decision(2),
      askDrafts: decision(3),
      offlineMaps: decision(0),
      darkMode: decision(0),
    },
  });

describe("Trial end", () => {
  it("before the end, says what changes on Free and offers to keep Plus", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/plans/free": freeLimits,
      "GET /v1/me/entitlements": () =>
        json(200, {
          plan: "plus",
          features: { upcomingTrips: decision(-1, 4), askDrafts: decision(-1, 1) },
          subscription: {
            state: "trial",
            willRenew: false,
            billingIssue: false,
            endsAt: "2099-03-05T12:00:00Z",
          },
        }),
    });
    await renderRouter(routes, { initialUrl: "/trial-end" });
    expect(await screen.findByText("Your Plus trial is ending")).toBeTruthy();
    expect(screen.getByText(/The trial ends on .*2099/)).toBeTruthy();
    expect(
      await screen.findByText(
        "Upcoming trips: you have 4 and Free allows 2. The extra ones can be read but not changed.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Ask drafts a month: you have/)).toBeNull();
    expect(screen.getByText("answer from Ask")).toBeTruthy();
    expect(screen.getByText("Offline maps: Plus only")).toBeTruthy();
    expect(screen.getByText(/Nothing you made is deleted/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Go back to Free" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Keep Plus" }));
    expect(await screen.findByText("Voyagami Plus")).toBeTruthy();
  });

  it("says a store trial turns into a paid one, and how to stop it", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/plans/free": freeLimits,
      "GET /v1/me/entitlements": () =>
        json(200, {
          plan: "plus",
          features: {},
          subscription: {
            state: "trial",
            willRenew: true,
            billingIssue: false,
            endsAt: "2099-03-05T12:00:00Z",
          },
        }),
    });
    await renderRouter(routes, { initialUrl: "/trial-end" });
    expect(await screen.findByText(/The store charges you when the trial ends/)).toBeTruthy();
    expect(screen.queryByText(/You are not charged/)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "How to cancel" }));
    expect(await screen.findByText("Change or cancel")).toBeTruthy();
  });

  it("opens once from Home after the trial ended", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips": () => json(200, { trips: [] }),
      "GET /v1/plans/free": freeLimits,
      "GET /v1/me/entitlements": () =>
        json(200, {
          plan: "free",
          features: { upcomingTrips: decision(2, 1) },
          trialEndedAt: "2099-03-05T12:00:00Z",
        }),
    });
    await renderRouter(routes);
    expect(await screen.findByText("Your Plus trial has ended")).toBeTruthy();
    expect(screen.getByText(/The trial ended on .*2099/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Get Plus again" })).toBeTruthy();
    await waitFor(() =>
      expect(mockStore.get("voyagami.trialEndSeen")).toBe("2099-03-05T12:00:00Z"),
    );
  });

  it("stays on Home when this trial end was already shown", async () => {
    mockStore.set("voyagami.trialEndSeen", "2099-03-05T12:00:00Z");
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips": () => json(200, { trips: [] }),
      "GET /v1/me/entitlements": () =>
        json(200, { plan: "free", features: {}, trialEndedAt: "2099-03-05T12:00:00Z" }),
    });
    await renderRouter(routes);
    expect(await screen.findByText("Your passport is empty. For now.")).toBeTruthy();
    expect(screen.queryByText("Your Plus trial has ended")).toBeNull();
  });
});
