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

const api = {
  "GET /v1/me": () => json(200, { id: "u1" }),
  "GET /v1/trips": () =>
    json(200, {
      trips: [
        {
          id: "t1",
          title: "Hanoi food week",
          ownerId: "u1",
          destinations: [{ name: "Hanoi", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh" }],
          dates: { start: "2099-11-19", end: "2099-11-21" },
          timeZone: "Asia/Ho_Chi_Minh",
          settlementCurrency: "VND",
          status: "planned",
          role: "owner",
        },
      ],
    }),
  "GET /v1/trips/t1/members": () =>
    json(200, {
      members: [
        { uid: "u1", role: "owner", status: "active", displayName: "Asha" },
        { uid: "u2", role: "editor", status: "active", displayName: "Ben" },
      ],
    }),
};

describe("Notifications list", () => {
  it("lists what needs me and what others changed, even when one list fails", async () => {
    mockApi({
      ...api,
      "GET /v1/trips/t1/polls": () => json(500, { code: "internal", message: "x" }),
      "GET /v1/trips/t1/balances": () =>
        json(200, {
          currency: "VND",
          balances: [],
          transfers: [{ fromUid: "u1", toUid: "u2", amountMinor: 80000 }],
        }),
      "GET /v1/trips/t1/tasks": () =>
        json(200, { tasks: [{ id: "k1", title: "Get a visa", done: false, assigneeUid: "u1" }] }),
      "GET /v1/trips/t1/activity": () =>
        json(200, {
          activity: [
            {
              id: "a1",
              kind: "stopAdded",
              actorUid: "u2",
              at: "2026-01-02T00:00:00Z",
              subject: "Pho 10",
            },
            {
              id: "a2",
              kind: "stopAdded",
              actorUid: "u1",
              at: "2026-01-02T00:00:00Z",
              subject: "My cafe",
            },
          ],
        }),
    });
    await renderRouter(routes, { initialUrl: "/inbox" });
    expect(await screen.findByText("Needs you · 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^You owe Ben .*80,000/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Get a visa/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Ben added Pho 10, Hanoi food week/ })).toBeTruthy();
    expect(screen.queryByText(/My cafe/)).toBeNull();
  });

  it("opens from Home and leads to the settings", async () => {
    mockApi(api);
    await renderRouter(routes, { initialUrl: "/" });
    await fireEvent.press(await screen.findByRole("button", { name: "Notifications" }));
    expect(await screen.findByText(/^All quiet/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Choose what buzzes your phone" }));
    expect(await screen.findByText(/^Pick what buzzes/)).toBeTruthy();
  });
});
