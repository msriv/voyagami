import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { darkPalette, lightPalette } from "@/theme/tokens";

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

const api = (allowed: boolean) => ({
  "GET /v1/me": () => json(200, { id: "u1", displayName: "Asha" }),
  "GET /v1/me/entitlements": () =>
    json(200, {
      plan: allowed ? "plus" : "free",
      features: {
        darkMode: { allowed, limit: allowed ? -1 : 0, used: 0, needsPlus: !allowed },
      },
    }),
});
describe("Appearance", () => {
  it("goes dark with Plus, and keeps the choice on the phone", async () => {
    mockApi(api(true));
    await renderRouter(routes, { initialUrl: "/profile" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Appearance/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Dark" }));
    await waitFor(() => expect(colours()).toContain(darkPalette.washi));
    await waitFor(() => expect(mockStore.get("voyagami.look")).toBe("dark"));
  });

  it("opens the paywall on Free", async () => {
    mockApi(api(false));
    await renderRouter(routes, { initialUrl: "/profile" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Appearance/ }));
    await waitFor(async () => {
      await fireEvent.press(screen.getByRole("button", { name: "Dark" }));
      expect(screen.getByText("Turn the lights down")).toBeTruthy();
    });
  });

  it("opens dark when that was chosen, and light again once Plus is gone", async () => {
    mockStore.set("voyagami.look", "dark");
    mockApi(api(true));
    await renderRouter(routes, { initialUrl: "/profile" });
    await screen.findByText("Appearance");
    expect(colours()).toContain(darkPalette.washi);
    screen.unmount();

    mockApi(api(false));
    await renderRouter(routes, { initialUrl: "/profile" });
    await screen.findByText("Appearance");
    await waitFor(() => expect(colours()).not.toContain(darkPalette.washi));
    expect(colours()).toContain(lightPalette.washi);
    expect(mockStore.get("voyagami.look")).toBe("dark");
  });
});

/** Every background on screen. */
function colours() {
  return JSON.stringify(screen.toJSON()).match(/(?<="backgroundColor":")[^"]+/g) ?? [];
}
