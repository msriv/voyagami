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
  mockPrices = {};
  mockStore.clear();
  mockStore.set("voyagami.accessToken", "a");
  mockStore.set("voyagami.refreshToken", "r");
  mockStore.set("voyagami.onboarded", "1");
});

let mockPrices: object = {};
jest.mock("../src/plans/prices", () => ({ usePlanPrices: () => mockPrices }));

const entitlements = (plan: string) => ({
  "GET /v1/me/entitlements": () => json(200, { plan, features: {} }),
});

describe("Plans", () => {
  it("shows three plans, marks the current one and never invents a price", async () => {
    mockApi(entitlements("plus"));
    await renderRouter(routes, { initialUrl: "/plans" });
    expect(await screen.findByText("Voyagami Plus")).toBeTruthy();
    expect(await screen.findByText("YOUR PLAN")).toBeTruthy();
    expect(screen.getAllByText("Price shown by the store").length).toBe(5);
    // The free trial is on yearly only.
    expect(screen.getByLabelText("Per year, 7 days free: Price shown by the store")).toBeTruthy();
    expect(screen.getByLabelText("Per month: Price shown by the store")).toBeTruthy();
    expect(screen.getByLabelText("Weekend, up to 4 days: Price shown by the store")).toBeTruthy();
  });

  it("says restore is not switched on when purchases are not set up", async () => {
    mockApi(entitlements("free"));
    await renderRouter(routes, { initialUrl: "/plans" });
    await fireEvent.press(await screen.findByRole("button", { name: "Restore purchases" }));
    await waitFor(() => expect(screen.getByText(/not switched on/)).toBeTruthy());
  });

  it("shows the store's prices exactly as given, and restores through the store", async () => {
    const restore = jest.fn(() => Promise.resolve());
    mockPrices = {
      plusMonthly: "€3.49",
      plusYearly: "€24.99",
      pass: { weekend: "€2.99", week: "€4.99", long: "€6.99" },
      restore,
    };
    mockApi(entitlements("free"));
    await renderRouter(routes, { initialUrl: "/plans" });
    expect(await screen.findByLabelText("Per year, 7 days free: €24.99")).toBeTruthy();
    expect(screen.getByLabelText("Per month: €3.49")).toBeTruthy();
    expect(screen.getByLabelText("Week, 5 to 10 days: €4.99")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Restore purchases" }));
    await waitFor(() => expect(screen.getByText(/purchases are back/)).toBeTruthy());
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("opens the paywall when any call answers limit_reached", async () => {
    mockApi({
      "GET /v1/me/entitlements": () =>
        json(403, { code: "limit_reached", message: "Limit.", feature: "multiCurrency" }),
    });
    await renderRouter(routes, { initialUrl: "/plans" });
    expect(await screen.findByText("Add a second currency?")).toBeTruthy();
  });

  it("compares Free and Plus from the server's table", async () => {
    mockApi({
      ...entitlements("free"),
      "GET /v1/plans/free": () =>
        json(200, {
          plan: "free",
          features: {
            upcomingTrips: { allowed: true, limit: 2, used: 0, needsPlus: false, readOnly: false },
            recapSeconds: { allowed: true, limit: 30, used: 0, needsPlus: false, readOnly: false },
            darkMode: { allowed: false, limit: 0, used: 0, needsPlus: true, readOnly: false },
          },
        }),
    });
    await renderRouter(routes, { initialUrl: "/plans" });
    expect(await screen.findByLabelText("Upcoming trips: Free, 2. Plus, No limit.")).toBeTruthy();
    expect(screen.getByLabelText("Recap length: Free, 30 seconds. Plus, No limit.")).toBeTruthy();
    expect(screen.getByLabelText("Dark mode: Free, Not included. Plus, Included.")).toBeTruthy();
  });
});

describe("Manage subscription", () => {
  it("says when Plus renews or ends, and flags a payment problem", async () => {
    mockApi({
      "GET /v1/me/entitlements": () =>
        json(200, {
          plan: "plus",
          features: {},
          subscription: {
            state: "subscribed",
            willRenew: false,
            billingIssue: true,
            endsAt: "2099-03-05T12:00:00Z",
            productId: "plus_monthly:monthly",
          },
        }),
    });
    await renderRouter(routes, { initialUrl: "/manage-subscription" });
    expect(await screen.findByText(/Plus ends on .*2099/)).toBeTruthy();
    expect(screen.getByText("Billed every month.")).toBeTruthy();
    expect(screen.getByText(/could not take your payment/)).toBeTruthy();
  });

  it("shows the plan, how to cancel, and opens the store page", async () => {
    mockApi(entitlements("plus"));
    await renderRouter(routes, { initialUrl: "/manage-subscription" });
    expect(await screen.findByText(/Plus is on/)).toBeTruthy();
    expect(screen.getByText(/so you change or cancel it there/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open the store's subscription page" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Restore purchases" }));
    await waitFor(() => expect(screen.getByText(/not switched on/)).toBeTruthy());
  });
});
