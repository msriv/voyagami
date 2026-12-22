import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Linking } from "react-native";

import { inaccessibleControls } from "../test-utils/a11y";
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

const story = {
  hook: "A bomber still lies in a pond",
  text: "It fell in 1972 and nobody took it away.",
  source: "Wikipedia",
  url: "https://en.wikipedia.org/wiki/B-52_Lake",
  licence: "CC BY-SA 4.0",
};
const draft = {
  days: [
    {
      day: 1,
      items: [
        { placeId: "w", name: "Clay village", group: "do", wildCard: true, note: "You like craft" },
        {
          placeId: "p1",
          name: "B-52 Lake",
          city: "Hanoi",
          group: "see",
          story,
          note: "Near your stay",
        },
      ],
    },
    { day: 9, items: [{ placeId: "p2", name: "Egg coffee stop", group: "eat" }] },
  ],
  remaining: 2,
};
const trip = { id: "t1", dates: { start: "2026-12-01", end: "2026-12-05" } };

const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole("button", { name }));

describe("Ask", () => {
  it("deals cards with their story and source, and adds what was kept on the right days", async () => {
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "POST /v1/trips/t1/ask/drafts": () => json(200, draft),
      "GET /v1/trips/t1": () => json(200, trip),
      "POST /v1/trips/t1/stops": () => json(200, { id: "s1" }),
    });
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue();
    await renderRouter(routes, { initialUrl: "/trips/t1/ask" });
    await press(/^Strange but true/);

    expect(await screen.findByText(story.hook)).toBeTruthy();
    expect(screen.getByText(story.text)).toBeTruthy();
    expect(screen.getByText("Near your stay")).toBeTruthy();
    expect(screen.getByLabelText("Card 1 of 3: B-52 Lake")).toBeTruthy();
    await fireEvent.press(screen.getByRole("link", { name: "Read more on Wikipedia" }));
    expect(open).toHaveBeenCalledWith(story.url);
    expect(inaccessibleControls()).toEqual([]);

    await press("Keep B-52 Lake");
    await press("Skip Egg coffee stop");
    await screen.findByRole("button", { name: /^Wild card/ });
    await press("Go back one card");
    await press("Keep Egg coffee stop");
    // The wild card comes last, face down, and says nothing until it is turned over.
    const back = await screen.findByRole("button", { name: /^Wild card/ });
    expect(screen.queryByText("Clay village")).toBeNull();
    expect(inaccessibleControls()).toEqual([]);
    await fireEvent.press(back);
    expect(await screen.findByText("Clay village")).toBeTruthy();
    await press("Skip Clay village");

    expect(await screen.findByText("Your finds")).toBeTruthy();
    expect(screen.getByText("2 more decks this month.")).toBeTruthy();
    await press("Add 2 to my trip");
    expect(await screen.findByText("Added 2 places to your trip.")).toBeTruthy();
    const stops = calls.filter((c) => c.key === "POST /v1/trips/t1/stops");
    expect(stops.map((c) => c.body)).toEqual([
      { date: "2026-12-01", place: { placeId: "p1" } },
      { date: "2026-12-05", place: { placeId: "p2" } }, // day 9 is past the end
    ]);

    await press("Deal me more");
    await screen.findByText(story.hook);
    const asks = calls.filter((c) => c.key === "POST /v1/trips/t1/ask/drafts");
    expect(asks[0]?.body).toMatchObject({ exclude: [] });
    expect(asks[1]?.body).toMatchObject({ exclude: ["w", "p1", "p2"] });
  });

  it("opens the calendar when the trip has no dates, and adds the places after it", async () => {
    let dates: object = { flexible: { days: 3 } };
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "POST /v1/trips/t1/ask/drafts": () => json(200, draft),
      "GET /v1/trips/t1": () => json(200, { ...trip, role: "owner", dates }),
      "GET /v1/trips/t1/stops": () => json(200, { stops: [] }),
      "PATCH /v1/trips/t1": () => {
        dates = trip.dates;
        return json(200, { ...trip, dates });
      },
      "POST /v1/trips/t1/stops": () => json(201, { id: "s1" }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/ask?idea=rain" });
    await press("Keep B-52 Lake");
    await press("Skip Egg coffee stop");
    await fireEvent.press(await screen.findByRole("button", { name: /^Wild card/ }));
    await press("Skip Clay village");
    await press("Add 1 to my trip");
    expect(await screen.findByText(/Add dates to your trip first/)).toBeTruthy();
    await press("Set dates");
    await press("Flexible");
    await press("Save dates");
    expect(await screen.findByText("Added 1 place to your trip.")).toBeTruthy();
    expect(calls.filter((c) => c.key === "POST /v1/trips/t1/stops")).toHaveLength(1);
  });

  it("starts at once from an idea tapped elsewhere, and does not add a place twice after a failure", async () => {
    let fail = true;
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "POST /v1/trips/t1/ask/drafts": () => json(200, draft),
      "GET /v1/trips/t1": () => json(200, trip),
      "POST /v1/trips/t1/stops": async (r) => {
        const body = (await r.clone().json()) as { place: { placeId: string } };
        return body.place.placeId === "p2" && fail
          ? json(500, { code: "internal", message: "x" })
          : json(200, { id: "s1" });
      },
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/ask?idea=rain" });
    await press("Keep B-52 Lake");
    await press("Keep Egg coffee stop");
    await fireEvent.press(await screen.findByRole("button", { name: /^Wild card/ }));
    await press("Skip Clay village");
    await press("Add 2 to my trip");
    expect(await screen.findByText(/We couldn't add them all/)).toBeTruthy();
    fail = false;
    await press("Add 1 to my trip");
    expect(await screen.findByText("Added 1 place to your trip.")).toBeTruthy();
    const added = calls
      .filter((c) => c.key === "POST /v1/trips/t1/stops")
      .map((c) => (c.body as { place: { placeId: string } }).place.placeId);
    expect(added.filter((p) => p === "p1")).toHaveLength(1);
    expect(calls.filter((c) => c.key === "POST /v1/trips/t1/ask/drafts")).toHaveLength(1);
  });

  it("asks in the person's own words, and says so when we have no places where the trip goes", async () => {
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "POST /v1/trips/t1/ask/drafts": () => json(200, { days: [], remaining: -1, covered: false }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/ask" });
    await press("Deal my cards");
    expect(screen.getByText("Write a few words about what you want first.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Or say it your way"), " Food walk ");
    await press("Deal my cards");
    expect(await screen.findByText(/We don't have places here yet/)).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({ prompt: "Food walk", exclude: [] });
  });

  it("says when a new city's places are on their way", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "POST /v1/trips/t1/ask/drafts": () =>
        json(200, { days: [], remaining: -1, covered: false, loading: true }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/ask" });
    await fireEvent.changeText(screen.getByLabelText("Or say it your way"), "Food walk");
    await press("Deal my cards");
    expect(await screen.findByText(/We're gathering places for this trip right now/)).toBeTruthy();
  });

  it("says a failed deck does not count, and asks again with the same words", async () => {
    let fail = true;
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "POST /v1/trips/t1/ask/drafts": () =>
        fail ? json(503, { code: "timeout", message: "x" }) : json(200, draft),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/ask" });
    await fireEvent.changeText(screen.getByLabelText("Or say it your way"), "Food walk");
    await press("Deal my cards");
    expect(await screen.findByText(/doesn't count toward your decks/)).toBeTruthy();
    expect(inaccessibleControls()).toEqual([]);
    fail = false;
    await press("Try again");
    expect(await screen.findByText(story.hook)).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({ prompt: "Food walk", exclude: [] });
  });

  it("shows the paywall when the monthly limit is used up", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "POST /v1/trips/t1/ask/drafts": () =>
        json(403, { code: "limit_reached", feature: "askDrafts", message: "limit" }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/ask" });
    await press(/^Surprise me/);
    expect(await screen.findByText("More Ask drafts this month")).toBeTruthy();
  });
});
