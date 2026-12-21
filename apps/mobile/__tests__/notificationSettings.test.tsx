import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { json, mockApi, routes } from "../test-utils/api";

const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn((k: string) => Promise.resolve(mockStore.get(k) ?? null)),
  setItemAsync: jest.fn((k: string, v: string) => Promise.resolve(void mockStore.set(k, v))),
  deleteItemAsync: jest.fn((k: string) => Promise.resolve(void mockStore.delete(k))),
}));
jest.mock("expo-font", () => ({ useFonts: () => [true, null] }));
jest.mock("expo-localization", () => ({
  ...jest.requireActual("expo-localization"),
  getLocales: () => [{ languageTag: "en-GB", regionCode: "GB" }],
  getCalendars: () => [{ timeZone: "Asia/Kolkata" }],
}));
jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));

beforeEach(() => {
  mockStore.clear();
  mockStore.set("voyagami.accessToken", "a");
  mockStore.set("voyagami.refreshToken", "r");
});

describe("Notification settings", () => {
  it("saves a switched-off kind and rolls back when saving fails", async () => {
    let fail = false;
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1", notifications: { pollCreated: false } }),
      "PATCH /v1/me": () =>
        fail ? json(500, { code: "internal", message: "no" }) : json(200, { id: "u1" }),
    });
    await renderRouter(routes, { initialUrl: "/notifications" });
    expect(
      await screen.findByRole("switch", { name: "Someone starts a poll", checked: false }),
    ).toBeTruthy();

    await fireEvent.press(
      screen.getByRole("switch", { name: "Someone adds a place", checked: true }),
    );
    await waitFor(() =>
      expect(calls.find((c) => c.key === "PATCH /v1/me")?.body).toEqual({
        notifications: { pollCreated: false, stopAdded: false },
      }),
    );

    fail = true;
    await fireEvent.press(
      screen.getByRole("switch", { name: "Someone adds a place", checked: false }),
    );
    expect(await screen.findByText(/couldn't save/)).toBeTruthy();
    expect(
      screen.getByRole("switch", { name: "Someone adds a place", checked: false }),
    ).toBeTruthy();
  });

  it("sets quiet hours with the phone's time zone and mutes one trip", async () => {
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips": () =>
        json(200, {
          trips: [
            { id: "t1", title: "Hanoi food week" },
            { id: "t2", title: "Goa" },
          ],
        }),
      "PATCH /v1/me": () => json(200, { id: "u1" }),
    });
    await renderRouter(routes, { initialUrl: "/notifications" });
    expect(
      await screen.findByRole("switch", { name: "Your free trial is ending", checked: true }),
    ).toBeTruthy();

    await fireEvent.press(screen.getByRole("switch", { name: "Quiet hours", checked: false }));
    await waitFor(() =>
      expect(calls.filter((c) => c.key === "PATCH /v1/me").at(-1)?.body).toEqual({
        quietHours: { enabled: true, start: "22:00", end: "07:00" },
        timeZone: "Asia/Kolkata",
      }),
    );
    await fireEvent.press(await screen.findByRole("button", { name: /^Starts: 23:00/ }));
    await waitFor(() =>
      expect(calls.filter((c) => c.key === "PATCH /v1/me").at(-1)?.body).toMatchObject({
        quietHours: { enabled: true, start: "23:00", end: "07:00" },
      }),
    );

    await fireEvent.press(await screen.findByRole("switch", { name: "Goa", checked: true }));
    await waitFor(() =>
      expect(calls.filter((c) => c.key === "PATCH /v1/me").at(-1)?.body).toEqual({
        mutedTrips: ["t2"],
      }),
    );
    expect(screen.getByRole("switch", { name: "Goa", checked: false })).toBeTruthy();
  });
});
