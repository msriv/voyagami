import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { json, mockApi, routes } from "../test-utils/api";

const mockShare = jest.fn();
jest.mock("expo-sharing", () => ({ shareAsync: mockShare }));
jest.mock("expo-file-system", () => ({
  Paths: { cache: "file:///cache" },
  Directory: class {
    exists = false;
  },
  File: Object.assign(jest.fn(), {
    downloadFileAsync: (url: string) => Promise.resolve({ uri: `file:///cache/${url}` }),
  }),
}));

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

const trip = {
  id: "t1",
  title: "Vietnam",
  dates: { start: "2026-11-19", end: "2026-11-27" },
};
const recap = {
  tripId: "t1",
  days: 9,
  stops: 34,
  crew: 4,
  distanceMeters: 12500,
  spentMinor: 1482000,
  currency: "VND",
  remainingMinor: 118000,
  settledUp: true,
  favouriteDay: { date: "2026-11-21", entries: 2 },
  highlights: [{ date: "2026-11-21", authorUid: "u2", text: "Fog on the bay." }],
};

const api = (r: object) => ({
  "GET /v1/me": () => json(200, { id: "u1" }),
  "GET /v1/trips/t1": () => json(200, trip),
  "GET /v1/trips/t1/members": () =>
    json(200, { members: [{ uid: "u2", role: "editor", status: "active", displayName: "Ben" }] }),
  "GET /v1/trips/t1/recap": () => json(200, r),
  "GET /v1/trips/t1/journal": () =>
    json(200, {
      entries: [
        {
          date: "2026-11-21",
          authorUid: "u2",
          visibility: "crew",
          title: "Lost in the fog",
          text: "Fog on the bay.",
          stopIds: [],
          photos: [
            { id: "a", url: "https://x.test/a.jpg" },
            { id: "b", url: "https://x.test/b.jpg" },
          ],
        },
        {
          date: "2026-11-20",
          authorUid: "u1",
          visibility: "private",
          text: "Mine.",
          stopIds: [],
          photos: [{ id: "c", url: "https://x.test/c.jpg" }],
        },
      ],
    }),
});

describe("Trip recap", () => {
  it("shows the stamp, numbers, money and highlights", async () => {
    mockApi(api(recap));
    await renderRouter(routes, { initialUrl: "/trips/t1/recap" });
    expect(await screen.findByText("Vietnam")).toBeTruthy();
    expect(
      screen.getByLabelText("Trip numbers: 9 days, 34 stops, 2 photos, 4 travellers"),
    ).toBeTruthy();
    expect(screen.getByText("Lost in the fog")).toBeTruthy();
    expect(screen.getByText("Everyone settled up")).toBeTruthy();
    expect(screen.getByText("Fog on the bay.")).toBeTruthy();
    expect(screen.getByText(/Ben/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Plan the next one" })).toBeTruthy();
  });

  it("says what is missing for a trip with nothing in it yet", async () => {
    mockApi(
      api({
        ...recap,
        stops: 0,
        spentMinor: 0,
        highlights: [],
        favouriteDay: undefined,
        remainingMinor: undefined,
        settledUp: undefined,
        distanceMeters: 0,
      }),
    );
    await renderRouter(routes, { initialUrl: "/trips/t1/recap" });
    expect(await screen.findByText(/your recap will fill in here/)).toBeTruthy();
  });

  it("offers a retry when the recap cannot load", async () => {
    mockApi({
      ...api(recap),
      "GET /v1/trips/t1/recap": () => json(500, { code: "internal", message: "x" }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/recap" });
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("Recap video", () => {
  const job = (o: object) => ({
    id: "j1",
    state: "queued",
    progress: 0,
    maxSeconds: 30,
    watermark: true,
    createdAt: "2026-11-01T00:00:00Z",
    ...o,
  });

  it("shares the video itself, not a link that runs out", async () => {
    mockApi({
      ...api(recap),
      "GET /v1/trips/t1/recap/video": () =>
        json(200, job({ state: "ready", progress: 100, url: "https://x.test/j1.mp4" })),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/recap" });
    await fireEvent.press(await screen.findByRole("button", { name: "Share video" }));
    await waitFor(() =>
      expect(mockShare).toHaveBeenCalledWith(
        "file:///cache/https://x.test/j1.mp4",
        expect.objectContaining({ mimeType: "video/mp4" }),
      ),
    );
  });

  it("starts a video, shows progress, and says what the plan gives", async () => {
    let posted = false;
    mockApi({
      ...api(recap),
      "GET /v1/trips/t1/recap/video": () =>
        posted
          ? json(200, job({ state: "rendering", progress: 40 }))
          : json(404, { code: "not_found", message: "x" }),
      "POST /v1/trips/t1/recap/video": () => {
        posted = true;
        return json(202, job({}));
      },
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/recap" });
    await fireEvent.press(await screen.findByRole("button", { name: "Make a video" }));
    expect(await screen.findByText(/Making your video/)).toBeTruthy();
  });

  it("is hidden while the server has no renderer", async () => {
    mockApi({
      ...api(recap),
      "GET /v1/trips/t1/recap/video": () => json(503, { code: "unavailable", message: "x" }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/recap" });
    await screen.findByText("Trip recap");
    expect(screen.queryByText("Recap video")).toBeNull();
  });
});
