import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { localStore } from "../src/local/store";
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

const names: Record<string, string> = { "Bearer mine": "Asha", "Bearer viewer": "Test viewer" };

function start() {
  mockStore.clear();
  mockStore.set("voyagami.accessToken", "mine");
  mockStore.set("voyagami.refreshToken", "mine-r");
  mockStore.set("voyagami.onboarded", "1");
  mockStore.set("voyagami.tour", "done");
  return mockApi({
    "GET /v1/me": (r) => {
      const name = names[r.headers.get("Authorization") ?? ""];
      return name ? json(200, { id: name, displayName: name }) : json(401, {});
    },
    "GET /v1/trips": () => json(200, { trips: [] }),
    "POST /v1/auth/otp/verify": () =>
      json(200, { accessToken: "viewer", refreshToken: "viewer-r", isNewUser: false }),
  });
}

const press = async (label: string | RegExp) => {
  const [button] = await screen.findAllByRole("button", { name: label });
  await act(async () => fireEvent.press(button as never));
};
const openProfile = async () =>
  act(async () => fireEvent.press(await screen.findByRole("tab", { name: "Profile" })));

afterEach(() => delete process.env.EXPO_PUBLIC_TEST_PEOPLE);

describe("View as", () => {
  it("is not in a build that did not ask for it", async () => {
    start();
    await renderRouter(routes, { initialUrl: "/profile" });
    expect(await screen.findByText("Sign out")).toBeTruthy();
    expect(screen.queryByText("View as")).toBeNull();
  });

  it("signs in as a crew viewer, and back again with the session that was kept", async () => {
    process.env.EXPO_PUBLIC_TEST_PEOPLE = "1";
    const calls = start();
    await renderRouter(routes, { initialUrl: "/profile" });
    expect(await screen.findByText("Asha")).toBeTruthy();
    await localStore().put("trips", ["mine"]);

    await press("View as, You");
    await press(/^Crew viewer,/);
    await waitFor(() => expect(mockStore.get("voyagami.accessToken")).toBe("viewer"));
    expect(calls.find((c) => c.key === "POST /v1/auth/otp/verify")?.body).toEqual({
      phone: "+15555550105",
      code: "123456",
    });
    expect(await localStore().get("trips")).not.toEqual(["mine"]);

    await openProfile();
    expect(await screen.findByText("Test viewer")).toBeTruthy();
    await press("View as, Crew viewer");
    await press(/^You,/);
    await waitFor(() => expect(mockStore.get("voyagami.accessToken")).toBe("mine"));
    expect(mockStore.get("voyagami.refreshToken")).toBe("mine-r");
    expect(mockStore.has("voyagami.ownSession")).toBe(false);
    await openProfile();
    expect(await screen.findByText("Asha")).toBeTruthy();
    expect(calls.some((c) => c.key === "POST /v1/auth/sign-out")).toBe(false);
  });

  it("does not switch while a change of yours is still unsent", async () => {
    process.env.EXPO_PUBLIC_TEST_PEOPLE = "1";
    const calls = start();
    await renderRouter(routes, { initialUrl: "/profile" });
    await screen.findByText("Asha");
    await localStore().put("queue-failed", [{ id: "e1" }]);
    await press("View as, You");
    await press(/^Crew viewer,/);
    expect(await screen.findByText(/haven't been sent yet/)).toBeTruthy();
    expect(calls.some((c) => c.key === "POST /v1/auth/otp/verify")).toBe(false);
  });
});
