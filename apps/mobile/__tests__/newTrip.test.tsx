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
});

const me = { "GET /v1/me": () => json(200, { id: "u1" }) };
/** What the steps after "Create trip" read. */
const started = {
  "POST /v1/trips": () => json(201, { id: "t1" }),
  "POST /v1/trips/t1/tasks": () => json(201, { id: "k1" }),
  "GET /v1/trips/t1": () =>
    json(200, {
      id: "t1",
      title: "Hanoi trip",
      settlementCurrency: "INR",
      dates: { flexible: { days: 7 } },
      destinations: [],
      timeZone: "Asia/Ho_Chi_Minh",
      role: "owner",
    }),
  "GET /v1/trips/t1/members": () =>
    json(200, { members: [{ status: "active" }, { status: "active" }, { status: "left" }] }),
};

describe("new trip", () => {
  it("asks for a stop before saving", async () => {
    const calls = mockApi(me);
    await renderRouter(routes, { initialUrl: "/trips/new" });
    await fireEvent.press(await screen.findByRole("button", { name: "Create trip" }));
    expect(await screen.findByText("Add at least one stop.")).toBeTruthy();
    expect(calls.some((c) => c.key === "POST /v1/trips")).toBe(false);
  });

  it("starts from the person's travel style", async () => {
    mockApi({
      "GET /v1/me": () =>
        json(200, { id: "u1", travelStyle: { interests: ["mountains", "wildlife"] } }),
    });
    await renderRouter(routes, { initialUrl: "/trips/new" });
    expect(await screen.findByText(/suit your travel style/)).toBeTruthy();
    const places = screen
      .getAllByRole("button")
      .map((b) => String(b.props.accessibilityLabel))
      .filter((l) => ["Hanoi", "Wayanad", "Munnar", "Sapa"].includes(l));
    expect(places).toEqual(["Wayanad", "Munnar", "Sapa", "Hanoi"]);
  });

  it("asks for both days when dates are chosen", async () => {
    mockApi(me);
    await renderRouter(routes, { initialUrl: "/trips/new" });
    await fireEvent.press(await screen.findByRole("button", { name: "Hanoi" }));
    await fireEvent.press(screen.getByRole("button", { name: "Create trip" }));
    expect(await screen.findByText("Choose the first and last day.")).toBeTruthy();
  });

  it("saves a flexible trip through the API and asks who is coming", async () => {
    const calls = mockApi({
      ...me,
      ...started,
    });
    await renderRouter(routes, { initialUrl: "/trips/new" });
    await fireEvent.press(await screen.findByRole("button", { name: "Hanoi" }));
    await fireEvent.press(screen.getByRole("button", { name: "Flexible" }));
    await fireEvent.press(screen.getByRole("button", { name: "One day more" }));
    await fireEvent.changeText(screen.getByLabelText("Settlement currency"), "inr");
    await fireEvent.press(screen.getByRole("button", { name: "Create trip" }));

    expect(await screen.findByText("Who's coming?")).toBeTruthy();
    const post = calls.find((c) => c.key === "POST /v1/trips");
    expect(post?.body).toMatchObject({
      title: "Hanoi trip",
      timeZone: "Asia/Ho_Chi_Minh",
      settlementCurrency: "INR",
      dates: { flexible: { days: 8 } },
      destinations: [{ name: "Hanoi", countryCode: "VN" }],
    });
  });

  it("saves fixed dates picked on the calendar", async () => {
    const calls = mockApi({ ...me, ...started });
    await renderRouter(routes, { initialUrl: "/trips/new" });
    await fireEvent.press(await screen.findByRole("button", { name: "Tokyo" }));
    // The calendar opens on the current month; day buttons are labelled with their full date.
    const days = screen.getAllByRole("button", { name: /\b(1|2|3)\b.*\d{4}/ }).slice(0, 2);
    for (const day of days) await fireEvent.press(day);
    await fireEvent.changeText(screen.getByLabelText("Settlement currency"), "JPY");
    await fireEvent.press(screen.getByRole("button", { name: "Create trip" }));
    expect(await screen.findByText("Who's coming?")).toBeTruthy();
    const body = calls.find((c) => c.key === "POST /v1/trips")?.body as {
      dates: { start: string; end: string };
    };
    expect(body.dates.start < body.dates.end).toBe(true);
  });

  const match = (
    name: string,
    countryCode: string,
    timeZone: string,
    severalTimeZones = false,
  ) => ({
    destination: { name, countryCode, timeZone, localCurrency: "ISK" },
    area: "Somewhere",
    severalTimeZones,
  });

  it("finds any city by typing, and saves it with its time zone", async () => {
    const calls = mockApi({
      ...me,
      "GET /v1/destinations/search": () =>
        json(200, { destinations: [match("Reykjavik", "IS", "Atlantic/Reykjavik")] }),
      "POST /v1/destinations/suggestions": () =>
        json(200, { suggestions: [match("Nuuk", "GL", "America/Nuuk")] }),
      ...started,
    });
    await renderRouter(routes, { initialUrl: "/trips/new" });
    const box = await screen.findByLabelText("Add a stop");
    await fireEvent.changeText(box, "reyk");
    await fireEvent.press(
      await screen.findByRole("button", { name: "Reykjavik, Iceland · Somewhere" }),
    );
    expect(box.props.value).toBe("");
    expect(screen.getByRole("button", { name: "Remove Reykjavik" })).toBeTruthy();
    await fireEvent.press(await screen.findByRole("button", { name: "Nuuk" }));
    expect(screen.getByText("Times on this trip are Reykjavik time.")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Flexible" }));
    await fireEvent.changeText(screen.getByLabelText("Settlement currency"), "INR");
    await fireEvent.press(screen.getByRole("button", { name: "Create trip" }));
    expect(await screen.findByText("Who's coming?")).toBeTruthy();
    expect(calls.find((c) => c.key === "POST /v1/trips")?.body).toMatchObject({
      timeZone: "Atlantic/Reykjavik",
      destinations: [
        {
          name: "Reykjavik",
          countryCode: "IS",
          timeZone: "Atlantic/Reykjavik",
          localCurrency: "ISK",
        },
        { name: "Nuuk" },
      ],
    });
  });

  it("says which time a country with several time zones uses, until a city is added", async () => {
    mockApi({
      ...me,
      "GET /v1/destinations/search": () =>
        json(200, { destinations: [match("Indonesia", "ID", "Asia/Makassar", true)] }),
      "POST /v1/destinations/suggestions": () =>
        json(200, { suggestions: [match("Malacca", "MY", "Asia/Kuala_Lumpur")] }),
    });
    await renderRouter(routes, { initialUrl: "/trips/new" });
    await fireEvent.changeText(await screen.findByLabelText("Add a stop"), "indo");
    await fireEvent.press(await screen.findByRole("button", { name: "Indonesia, Somewhere" }));
    expect(screen.getByText(/several time zones.*Makassar time/)).toBeTruthy();
    await fireEvent.press(await screen.findByRole("button", { name: "Malacca" }));
    expect(screen.queryByText(/several time zones/)).toBeNull();
    expect(screen.getByText("Times on this trip are Malacca time.")).toBeTruthy();
  });

  it("still offers the places it knows when the search is down, and says when nothing matches", async () => {
    let down = true;
    mockApi({
      ...me,
      "GET /v1/destinations/search": () =>
        down ? json(503, { code: "unavailable", message: "x" }) : json(200, { destinations: [] }),
    });
    await renderRouter(routes, { initialUrl: "/trips/new" });
    const box = await screen.findByLabelText("Add a stop");
    await fireEvent.changeText(box, "hano");
    expect(screen.getByRole("button", { name: "Hanoi, Vietnam" })).toBeTruthy();
    expect(await screen.findByText(/Search isn't working/)).toBeTruthy();
    down = false;
    await fireEvent.changeText(box, "zzzz");
    expect(await screen.findByText(/No city, region or country called/)).toBeTruthy();
  });

  it("puts the first jobs of a trip abroad on its checklist, and saves a budget", async () => {
    const calls = mockApi({ ...me, ...started, "PATCH /v1/trips/t1": () => json(200, {}) });
    const view = await renderRouter(routes, { initialUrl: "/trips/new" });
    await fireEvent.press(await screen.findByRole("button", { name: "Hanoi" }));
    await fireEvent.press(screen.getByRole("button", { name: "Flexible" }));
    await fireEvent.changeText(screen.getByLabelText("Settlement currency"), "INR");
    await fireEvent.press(screen.getByRole("button", { name: "Create trip" }));

    await fireEvent.press(await screen.findByRole("button", { name: "Next: a budget" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.key === "POST /v1/trips/t1/tasks").map((c) => c.body)).toEqual([
        { title: "Check if you need a visa for Vietnam" },
        { title: expect.stringMatching(/^Sort out money for Vietnam/) as string },
        { title: "Get a SIM or eSIM for Vietnam" },
        { title: "Pack a plug adapter" },
      ]),
    );
    const save = screen.getByRole("button", { name: "Save and open the trip" });
    await fireEvent.press(save);
    expect(screen.getByText(/Enter an amount/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(/INR/), "50000");
    expect(await screen.findByText(/× 2 travellers = ₹1/)).toBeTruthy();
    await fireEvent.press(save);
    await waitFor(() => expect(view.getPathname()).toBe("/trips/t1"));
    expect(calls.find((c) => c.key === "PATCH /v1/trips/t1")?.body).toEqual({
      budget: { scope: "perPerson", amount: { amountMinor: 5000000, currency: "INR" } },
    });
  });

  it("goes to the trip when both steps are skipped", async () => {
    const calls = mockApi({ ...me, ...started });
    const view = await renderRouter(routes, { initialUrl: "/trips/t1/start" });
    await fireEvent.press(await screen.findByRole("button", { name: "Skip" }));
    expect(screen.getByText("Set a budget?")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(view.getPathname()).toBe("/trips/t1"));
    expect(calls.some((c) => c.key === "PATCH /v1/trips/t1")).toBe(false);
  });
});
