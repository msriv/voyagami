import { Share } from "react-native";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { json, mockApi, routes } from "../test-utils/api";
import { turn } from "../test-utils/wheel";

const mockLibrary = jest.fn();
const mockCamera = jest.fn();
const mockCameraAllowed = jest.fn();
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: mockLibrary,
  launchCameraAsync: mockCamera,
  requestCameraPermissionsAsync: mockCameraAllowed,
}));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  ImageManipulator: {
    manipulate: (uri: string) => ({
      resize: jest.fn(),
      renderAsync: () =>
        Promise.resolve({ saveAsync: () => Promise.resolve({ uri: `${uri}.small` }) }),
    }),
  },
}));
jest.mock("expo-file-system", () => ({
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    base64 = () => Promise.resolve(`bytes of ${this.uri}`);
  },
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

const trip = (role: string) => ({
  id: "t1",
  title: "Hanoi food week",
  ownerId: "u1",
  destinations: [{ name: "Hanoi", countryCode: "VN", timeZone: "Asia/Ho_Chi_Minh" }],
  dates: { start: "2099-11-19", end: "2099-11-21" },
  timeZone: "Asia/Ho_Chi_Minh",
  settlementCurrency: "VND",
  status: "planned",
  role,
});

const expense = (
  id: string,
  description: string,
  date: string,
  amountMinor: number,
  by = "u1",
) => ({
  id,
  description,
  paidByUid: by,
  date,
  original: { amountMinor, currency: "VND" },
  settlement: { amountMinor, currency: "VND" },
  split: { method: "equal", shares: [{ uid: "u1", amountMinor }] },
  createdBy: "u1",
});

const spent = (expenses: object[]) =>
  (expenses as { settlement: { amountMinor: number } }[]).reduce(
    (n, x) => n + x.settlement.amountMinor,
    0,
  );

const base = (role = "owner", expenses: object[] = [], budget: object = {}) => ({
  "GET /v1/trips/t1/budget": () =>
    json(200, {
      currency: "VND",
      spentMinor: spent(expenses),
      overBudget: false,
      byCategory: [],
      ...budget,
    }),
  "GET /v1/me": () => json(200, { id: "u1" }),
  "GET /v1/trips/t1/members": () =>
    json(200, { members: [{ uid: "u1", role: "owner", status: "active", displayName: "Asha" }] }),
  "GET /v1/trips/t1": () => json(200, trip(role)),
  "GET /v1/trips/t1/expenses": () => json(200, { expenses }),
});

describe("Money", () => {
  it("lists spending by day with a total, in the trip's currency", async () => {
    mockApi(
      base("owner", [
        expense("e1", "Pho", "2099-11-20", 50000),
        expense("e2", "Taxi", "2099-11-19", 120000, "u2"),
      ]),
    );
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    expect(await screen.findByText("Pho")).toBeTruthy();
    expect(screen.getByText("Taxi")).toBeTruthy();
    expect(screen.getByText("Paid by you")).toBeTruthy();
    expect(screen.getByText("Paid by Former member")).toBeTruthy();
    expect(screen.getByText(/170,000/)).toBeTruthy();
  });

  it("shows the empty state and hides Add for viewers", async () => {
    mockApi(base("viewer"));
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    expect(await screen.findByText("No spending yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add an expense" })).toBeNull();
  });

  it("deletes an expense", async () => {
    let left = [expense("e1", "Pho", "2099-11-20", 50000)];
    const calls = mockApi({
      ...base("owner"),
      "GET /v1/trips/t1/expenses": () => json(200, { expenses: left }),
      "DELETE /v1/trips/t1/expenses/e1": () => {
        left = [];
        return json(204);
      },
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Pho/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Delete this expense" }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === "DELETE /v1/trips/t1/expenses/e1")).toBe(true),
    );
    await waitFor(() => expect(screen.queryByText("Pho")).toBeNull());
  });
});

describe("Export", () => {
  it("shares the CSV for any member, and only when there is spending", async () => {
    const share = jest
      .spyOn(Share, "share")
      .mockResolvedValue({ action: "sharedAction", activityType: undefined });
    mockApi({
      ...base("viewer", [expense("e1", "Pho", "2099-11-20", 50000)]),
      "GET /v1/trips/t1/expenses/export": () =>
        new Response("date,description\n2099-11-20,Pho\n", {
          status: 200,
          headers: { "Content-Type": "text/csv" },
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    await fireEvent.press(await screen.findByRole("button", { name: "Export as CSV" }));
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith({
        title: "Hanoi food week expenses",
        message: "date,description\n2099-11-20,Pho\n",
      }),
    );
  });

  it("hides export when nothing was spent", async () => {
    mockApi(base());
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    expect(await screen.findByText("No spending yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Export as CSV" })).toBeNull();
  });
});

describe("Budget", () => {
  it("shows what is left, or what is over", async () => {
    mockApi(
      base("owner", [expense("e1", "Pho", "2099-11-20", 50000)], {
        targetMinor: 200000,
        remainingMinor: 150000,
        byCategory: [{ category: "food", spentMinor: 50000 }],
      }),
    );
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    expect(await screen.findByText(/150,000.*left of.*200,000/)).toBeTruthy();
    expect(screen.getByText("Food")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change the budget" })).toBeTruthy();
  });

  it("lets the owner set a budget, and nobody else", async () => {
    const calls = mockApi({
      ...base("owner"),
      "PATCH /v1/trips/t1": () => json(200, trip("owner")),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    await fireEvent.press(await screen.findByRole("button", { name: "Set a budget" }));
    await fireEvent.changeText(screen.getByLabelText(/^Budget in VND/), "2000000");
    await fireEvent.press(screen.getByRole("button", { name: "For each person" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save budget" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "PATCH /v1/trips/t1")?.body).toEqual({
        budget: { scope: "perPerson", amount: { amountMinor: 2000000, currency: "VND" } },
      }),
    );
  });

  it("hides the budget button from editors", async () => {
    mockApi(base("editor"));
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    expect(await screen.findByText("No spending yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Set a budget" })).toBeNull();
  });
});

describe("Live rates", () => {
  // The person's home currency is rupees and the trip runs in dong: 1 rupee = 282 dong.
  const quote = (from: string, to: string, hoursOld = 0) => ({
    from,
    to,
    rate:
      from === "VND"
        ? { numerator: 354, denominator: 1000 }
        : { numerator: 1000, denominator: 354 },
    asOf: "2026-12-21",
    fetchedAt: new Date(Date.now() - hoursOld * 3_600_000).toISOString(),
  });
  const home = {
    "GET /v1/me": () =>
      json(200, {
        id: "u1",
        homeRegion: "IN",
        homeCurrency: "INR",
        units: { distance: "km", temperature: "c", clock: "24h", firstWeekday: 1 },
        regionSource: "confirmed",
      }),
  };

  it("shows the rate, its age and the total in the home currency", async () => {
    const calls = mockApi({
      ...base("owner", [expense("e1", "Pho", "2099-11-20", 282000)]),
      ...home,
      "GET /v1/rates": () => json(200, quote("VND", "INR")),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    expect(await screen.findByText(/^₹1 = ₫\s?282$/)).toBeTruthy();
    expect(screen.getByText(/^Central bank rate for .*21.*, checked at/)).toBeTruthy();
    expect(screen.getByText("About ₹998.28")).toBeTruthy();
    expect(screen.getByText("Expenses keep the rate they were saved with.")).toBeTruthy();
    expect(calls.some((c) => c.key === "GET /v1/rates")).toBe(true);
  });

  it("marks an old rate as saved", async () => {
    mockApi({ ...base(), ...home, "GET /v1/rates": () => json(200, quote("VND", "INR", 5)) });
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    expect(await screen.findByText(/^Saved rate for .*21/)).toBeTruthy();
  });

  it("says so when there is no rate, and still shows the spending", async () => {
    mockApi({
      ...base("owner", [expense("e1", "Pho", "2099-11-20", 50000)]),
      ...home,
      "GET /v1/rates": () => json(503, { code: "unavailable", message: "x" }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    expect(await screen.findByText("We can't get a rate for INR right now.")).toBeTruthy();
    expect(screen.getByText("Pho")).toBeTruthy();
  });

  it("keeps an expense at the rate it was saved with", async () => {
    mockApi({
      ...base("owner", [
        {
          ...expense("e1", "Tour", "2099-11-20", 500000),
          original: { amountMinor: 200000, currency: "INR" },
          rate: { numerator: 5, denominator: 2 },
        },
      ]),
      ...home,
      "GET /v1/rates": () => json(200, quote("VND", "INR")),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Tour/ }));
    expect(screen.getByText(/^₹2,000, saved at ₹1 = ₫\s?250$/)).toBeTruthy();
  });

  it("asks for a typed rate the readable way round and sends it the right way", async () => {
    const calls = mockApi({
      ...base(),
      ...home,
      "GET /v1/trips/t1": () => json(200, { ...trip("owner"), settlementCurrency: "INR" }),
      "GET /v1/rates": () => json(200, quote("VND", "INR")),
      "POST /v1/trips/t1/expenses": () => json(201, expense("e1", "Pho", "2099-11-19", 1)),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/add-expense" });
    await fireEvent.changeText(await screen.findByLabelText("What was it for?"), "Pho");
    await fireEvent.press(await screen.findByRole("button", { name: "Currency: INR" }));
    await turn("Currency");
    await fireEvent.changeText(screen.getByLabelText(/^Amount in VND/), "282000");
    expect(await screen.findByText(/^About ₹1 = ₫\s?282$/)).toBeTruthy();
    expect(screen.getByText(/checked at/)).toBeTruthy();
    expect(screen.getByText("About ₹998.28 in the trip's currency")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(/^Your rate: VND for one INR/), "300");
    expect(screen.getByText("About ₹940 in the trip's currency")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/trips/t1/expenses")?.body).toMatchObject({
        original: { amountMinor: 282000, currency: "VND" },
        rate: { numerator: 1, denominator: 3 },
      }),
    );
  });
});

describe("Payer name", () => {
  it("shows who paid", async () => {
    mockApi({
      ...base("owner", [expense("e1", "Pho", "2099-11-19", 50000, "u2")]),
      "GET /v1/trips/t1/members": () =>
        json(200, {
          members: [
            { uid: "u1", role: "owner", status: "active", displayName: "Asha" },
            { uid: "u2", role: "editor", status: "active", displayName: "Ben" },
          ],
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/money" });
    expect(await screen.findByText("Paid by Ben")).toBeTruthy();
  });
});

describe("Add expense", () => {
  it("saves an equal split to yourself in minor units", async () => {
    const calls = mockApi({
      ...base(),
      "POST /v1/trips/t1/expenses": () => json(201, expense("e1", "Pho", "2099-11-19", 50000)),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/add-expense" });
    await fireEvent.changeText(await screen.findByLabelText("What was it for?"), "Pho");
    await fireEvent.changeText(screen.getByLabelText(/^Amount in VND/), "50000");
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/trips/t1/expenses")?.body).toEqual({
        id: expect.any(String),
        description: "Pho",
        paidByUid: "u1",
        date: "2099-11-19",
        original: { amountMinor: 50000, currency: "VND" },
        split: { method: "equal", parts: [{ uid: "u1" }] },
      }),
    );
  });

  it("lets the crew pick who paid and who shares", async () => {
    const calls = mockApi({
      ...base(),
      "GET /v1/trips/t1/members": () =>
        json(200, {
          members: [
            { uid: "u1", role: "owner", status: "active", displayName: "Asha" },
            { uid: "u2", role: "editor", status: "active", displayName: "Ben" },
          ],
        }),
      "POST /v1/trips/t1/expenses": () => json(201, expense("e1", "Pho", "2099-11-19", 50000)),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/add-expense" });
    await fireEvent.changeText(await screen.findByLabelText("What was it for?"), "Pho");
    await fireEvent.changeText(screen.getByLabelText(/^Amount in VND/), "50000");
    await fireEvent.press(await screen.findByRole("button", { name: "Who paid: You" }));
    await turn("Who paid");
    await fireEvent.press(screen.getByRole("button", { name: "Ben" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(() => {
      const body = calls.find((c) => c.key === "POST /v1/trips/t1/expenses")?.body as {
        paidByUid: string;
        split: unknown;
      };
      expect(body.paidByUid).toBe("u2");
      expect(body.split).toEqual({ method: "equal", parts: [{ uid: "u1" }] });
    });
  });

  it("splits by amounts that must add up, or by shares", async () => {
    const calls = mockApi({
      ...base(),
      "GET /v1/trips/t1/members": () =>
        json(200, {
          members: [
            { uid: "u1", role: "owner", status: "active", displayName: "Asha" },
            { uid: "u2", role: "editor", status: "active", displayName: "Ben" },
          ],
        }),
      "POST /v1/trips/t1/expenses": () => json(500, { code: "internal", message: "x" }),
    });
    const sent = () =>
      calls
        .filter((c) => c.key === "POST /v1/trips/t1/expenses")
        .map((c) => (c.body as { split: unknown }).split);
    const save = () => fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    await renderRouter(routes, { initialUrl: "/trips/t1/add-expense" });
    await fireEvent.changeText(await screen.findByLabelText("What was it for?"), "Pho");
    await fireEvent.changeText(screen.getByLabelText(/^Amount in VND/), "50000");

    await fireEvent.press(await screen.findByRole("radio", { name: "Amounts" }));
    await fireEvent.changeText(screen.getByLabelText("Amount for You, in VND"), "20000");
    expect(screen.getByText(/30,000 left to share out/)).toBeTruthy();
    await save();
    expect(
      await screen.findByText("The amounts need to add up to the whole expense."),
    ).toBeTruthy();
    expect(sent()).toEqual([]);
    await fireEvent.changeText(screen.getByLabelText("Amount for Ben, in VND"), "30000");
    expect(screen.getByText("It adds up.")).toBeTruthy();
    await save();
    await waitFor(() =>
      expect(sent()).toEqual([
        {
          method: "exact",
          parts: [
            { uid: "u1", value: 20000 },
            { uid: "u2", value: 30000 },
          ],
        },
      ]),
    );

    await fireEvent.press(await screen.findByRole("radio", { name: "Shares" }));
    await fireEvent.press(screen.getByRole("button", { name: "More shares for Ben" }));
    expect(screen.getByText(/33,333/)).toBeTruthy();
    await save();
    await waitFor(() =>
      expect(sent()[1]).toEqual({
        method: "shares",
        parts: [
          { uid: "u1", value: 1 },
          { uid: "u2", value: 2 },
        ],
      }),
    );
  });

  it("asks for a valid amount and a description", async () => {
    mockApi(base());
    await renderRouter(routes, { initialUrl: "/trips/t1/add-expense" });
    await fireEvent.press(await screen.findByRole("button", { name: "Save expense" }));
    expect(await screen.findByText("Say what it was for.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("What was it for?"), "Pho");
    await fireEvent.changeText(screen.getByLabelText(/^Amount in VND/), "12.5");
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    expect(await screen.findByText(/Enter an amount more than zero/)).toBeTruthy();
  });

  it("adds an expense in another currency with the suggested rate", async () => {
    const calls = mockApi({
      ...base(),
      "GET /v1/rates": () =>
        json(200, {
          from: "USD",
          to: "VND",
          rate: { numerator: 250, denominator: 1 },
          asOf: "2099-11-19",
          fetchedAt: new Date().toISOString(),
        }),
      "POST /v1/trips/t1/expenses": () => json(201, expense("e1", "Tour", "2099-11-19", 499750)),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/add-expense" });
    await fireEvent.changeText(await screen.findByLabelText("What was it for?"), "Tour");
    await fireEvent.press(await screen.findByRole("button", { name: "Currency: VND" }));
    await turn("Currency");
    await fireEvent.changeText(screen.getByLabelText(/^Currency code/), "usd");
    await fireEvent.changeText(screen.getByLabelText(/^Amount in USD/), "19.99");
    expect(await screen.findByText(/About .*in the trip's currency/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/trips/t1/expenses")?.body).toMatchObject({
        original: { amountMinor: 1999, currency: "USD" },
        rate: { numerator: 250, denominator: 1 },
      }),
    );
  });

  it("asks for a typed rate when there is none, and sends it", async () => {
    const calls = mockApi({
      ...base(),
      "GET /v1/rates": () => json(404, { code: "not_found", message: "x" }),
      "POST /v1/trips/t1/expenses": () => json(201, expense("e1", "Tour", "2099-11-19", 1)),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/add-expense" });
    await fireEvent.changeText(await screen.findByLabelText("What was it for?"), "Tour");
    await fireEvent.press(await screen.findByRole("button", { name: "Currency: VND" }));
    await turn("Currency");
    await fireEvent.changeText(screen.getByLabelText(/^Currency code/), "XTS");
    expect(await screen.findByText(/No rate for XTS to VND/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(/^Amount in XTS/), "10");
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    expect(await screen.findByText("Type the rate to use for this currency.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(/^Your rate/), "25000");
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/trips/t1/expenses")?.body).toMatchObject({
        original: { amountMinor: 1000, currency: "XTS" },
        rate: { numerator: 250, denominator: 1 },
      }),
    );
  });
});

describe("Scan a receipt", () => {
  const crew = {
    ...base(),
    "GET /v1/trips/t1/members": () =>
      json(200, {
        members: [
          { uid: "u1", role: "owner", status: "active", displayName: "Asha" },
          { uid: "u2", role: "editor", status: "active", displayName: "Ben" },
        ],
      }),
    "POST /v1/trips/t1/expenses": () => json(201, expense("e1", "Bun Cha 34", "2099-11-20", 1)),
  };
  const receipt = {
    merchant: "Bun Cha 34",
    date: "2099-11-20",
    category: "food",
    total: { amountMinor: 220000, currency: "VND" },
    items: [
      { name: "2 x Bun cha", amountMinor: 160000 },
      { name: "Beer", amountMinor: 40000 },
    ],
  };
  const photo = { assets: [{ uri: "file:///r.jpg", width: 3000, height: 4000 }] };
  const open = async () => {
    await renderRouter(routes, { initialUrl: "/trips/t1/add-expense" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Scan a receipt/ }));
  };

  it("fills in the form and splits by who had what, with the service charge on top", async () => {
    mockCameraAllowed.mockResolvedValue({ granted: true });
    mockCamera.mockResolvedValue(photo);
    const calls = mockApi({
      ...crew,
      "POST /v1/trips/t1/expenses/receipt": () => json(200, { receipt }),
    });
    await open();
    await fireEvent.press(screen.getByRole("button", { name: /^Take a photo/ }));
    expect(await screen.findByText("Who had what?")).toBeTruthy();
    expect(calls.find((c) => c.key.endsWith("/receipt"))?.body).toEqual({
      jpegBase64: "bytes of file:///r.jpg.small",
    });
    expect(screen.getByDisplayValue("Bun Cha 34")).toBeTruthy();
    expect(screen.getByDisplayValue("220000")).toBeTruthy();

    // Ben did not have the beer.
    await fireEvent.press(screen.getByRole("button", { name: "Ben shares Beer" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/trips/t1/expenses")?.body).toMatchObject({
        description: "Bun Cha 34",
        category: "food",
        date: "2099-11-20",
        original: { amountMinor: 220000, currency: "VND" },
        split: {
          method: "exact",
          parts: [
            { uid: "u1", value: 132000 },
            { uid: "u2", value: 88000 },
          ],
        },
      }),
    );
  });

  it("says so when the photo is not a receipt, and when the camera is off", async () => {
    mockLibrary.mockResolvedValue(photo);
    mockCameraAllowed.mockResolvedValue({ granted: false });
    mockApi({ ...crew, "POST /v1/trips/t1/expenses/receipt": () => json(200, {}) });
    await open();
    await fireEvent.press(screen.getByRole("button", { name: /^Take a photo/ }));
    expect(await screen.findByText(/can't use the camera/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: /^Choose a photo/ }));
    expect(await screen.findByText(/couldn't read a receipt/)).toBeTruthy();
  });

  it("opens the paywall when only the server knows the plan is too small", async () => {
    mockLibrary.mockResolvedValue(photo);
    mockApi({
      ...crew,
      "POST /v1/trips/t1/expenses/receipt": () =>
        json(403, { code: "limit_reached", message: "x", feature: "receiptScans" }),
    });
    await open();
    await fireEvent.press(screen.getByRole("button", { name: /^Choose a photo/ }));
    expect(await screen.findByText("Try Plus free for 7 days")).toBeTruthy();
    expect(screen.queryByText("Something went wrong. Try again.")).toBeNull();
  });

  it("opens the paywall before the photo when the plan is known to be too small", async () => {
    const calls = mockApi({
      ...crew,
      "GET /v1/trips/t1/entitlements": () =>
        json(200, {
          plan: "free",
          features: { receiptScans: { allowed: false, limit: 0, used: 0, needsPlus: true } },
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/add-expense" });
    const scan = await screen.findByRole("button", { name: /^Scan a receipt/ });
    await waitFor(() => expect(calls.some((c) => c.key.endsWith("/entitlements"))).toBe(true));
    // The answer is on its way. Pressing inside waitFor would break act for later tests.
    await act(() => new Promise<void>((done) => setTimeout(done, 100)));
    await fireEvent.press(scan);
    expect(await screen.findByText("Try Plus free for 7 days")).toBeTruthy();
    expect(screen.queryByText("Take a photo")).toBeNull();
  });
});
