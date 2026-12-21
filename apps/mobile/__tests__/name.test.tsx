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

const title = "What should we call you?";
const hidden = { includeHiddenElements: true };
let name: string | undefined;

function start(onboarded: boolean) {
  mockStore.clear();
  mockStore.set("voyagami.accessToken", "a");
  mockStore.set("voyagami.refreshToken", "r");
  if (onboarded) mockStore.set("voyagami.onboarded", "1");
  const me = () => json(200, { id: "u1", avatarSeed: "s1", ...(name && { displayName: name }) });
  return mockApi({
    "GET /v1/me": me,
    "PATCH /v1/me": async (r) => {
      name = ((await r.json()) as { displayName?: string }).displayName ?? name;
      return me();
    },
    "GET /v1/trips": () => json(200, { trips: [] }),
  });
}

const press = async (label: string) => {
  const button = await screen.findByRole("button", { name: label });
  await act(async () => fireEvent.press(button));
};

beforeEach(async () => {
  name = undefined;
  await localStore().remove("nameLater");
});

describe("the question for a name", () => {
  it("meets someone already signed in without a name, without the tour on top, and saves it", async () => {
    const calls = start(true);
    await renderRouter(routes, { initialUrl: "/" });
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Skip the tour" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await act(async () => fireEvent.changeText(screen.getByLabelText("Your name"), "  Asha "));
    await press("Save");
    expect(await screen.findByText(/^Good (morning|afternoon|evening), Asha$/)).toBeTruthy();
    expect(calls.find((c) => c.key === "PATCH /v1/me")?.body).toEqual({ displayName: "Asha" });
  });

  it("can be put off", async () => {
    start(true);
    await renderRouter(routes, { initialUrl: "/" });
    await screen.findByText(title);
    await press("Not now");
    expect(await screen.findByText(/^Good (morning|afternoon|evening)$/)).toBeTruthy();
    expect(await localStore().get("nameLater")).toBe(true);
  });

  it("does not come back on the next open once it was put off", async () => {
    await localStore().put("nameLater", true);
    start(true);
    await renderRouter(routes, { initialUrl: "/" });
    expect(await screen.findByText(/^Good (morning|afternoon|evening)$/)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("avatar-s1", hidden)).toBeTruthy());
    expect(screen.queryByText(title)).toBeNull();
  });

  it("comes after the region step on a first run", async () => {
    start(false);
    await renderRouter(routes, { initialUrl: "/onboarding/region" });
    await press("Continue");
    await screen.findByText(title);
    await press("Not now");
    expect(await screen.findByText("How do you like to travel?")).toBeTruthy();
  });

  it("is skipped when the account already has a name, as after a sign-in that brings one", async () => {
    name = "Asha";
    start(false);
    await renderRouter(routes, { initialUrl: "/onboarding/region" });
    await press("Continue");
    expect(await screen.findByText("How do you like to travel?")).toBeTruthy();
  });

  it("opens from Profile to change the name and comes back", async () => {
    name = "Asha";
    start(true);
    await renderRouter(routes, { initialUrl: "/profile" });
    await waitFor(() => expect(screen.getAllByText("Asha").length).toBeGreaterThan(0));
    await press("Change your name");
    const input = await screen.findByLabelText("Your name");
    expect(input.props.value).toBe("Asha");
    await act(async () => fireEvent.changeText(input, "Asha Rao"));
    await press("Save");
    expect(await screen.findByRole("button", { name: "Change your name" })).toBeTruthy();
    expect(screen.getAllByText("Asha Rao").length).toBeGreaterThan(0);
  });
});
