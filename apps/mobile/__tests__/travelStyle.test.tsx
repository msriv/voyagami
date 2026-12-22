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

describe("Travel style", () => {
  it("changes the travel style later, starting from what was said", async () => {
    const calls = mockApi({
      "GET /v1/me": () =>
        json(200, { id: "u1", travelStyle: { interests: ["beaches"], pace: "slow" } }),
      "PATCH /v1/me": () => json(200, { id: "u1" }),
    });
    await renderRouter(routes, { initialUrl: "/profile" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Your travel style/ }));
    const save = await screen.findByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    expect(screen.getByRole("button", { name: "Beaches" })).toBeSelected();
    await fireEvent.press(screen.getByRole("button", { name: "Mountains" }));
    await fireEvent.press(save);
    await waitFor(() =>
      expect(calls.find((c) => c.key === "PATCH /v1/me")?.body).toEqual({
        travelStyle: { interests: ["beaches", "mountains"], pace: "slow" },
      }),
    );
  });
});
