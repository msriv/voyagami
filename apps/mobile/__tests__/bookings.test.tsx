import { Linking } from "react-native";
import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { json, mockApi, routes } from "../test-utils/api";
import { turn } from "../test-utils/wheel";

const mockUpload = jest.fn();
jest.mock("expo-file-system", () => ({
  UploadType: { BINARY_CONTENT: 0 },
  File: class {
    static pickFileAsync(): Promise<unknown> {
      const result = { uri: "file:///t.pdf", name: "ticket.pdf", size: 5000 };
      return Promise.resolve({ canceled: false, result });
    }
    upload = (...a: unknown[]) => {
      mockUpload(...a);
      return Promise.resolve({ status: 200 });
    };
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

const base = (role = "owner", bookings: object[] = []) => ({
  "GET /v1/trips/t1": () => json(200, trip(role)),
  "GET /v1/trips/t1/bookings": () => json(200, { bookings }),
});

describe("Bookings", () => {
  it("lists bookings soonest first, undated last, with local times", async () => {
    mockApi(
      base("owner", [
        { id: "b3", kind: "stay", title: "Old Quarter hotel" },
        {
          id: "b2",
          kind: "train",
          title: "Night train",
          startsAt: "2099-11-20T12:00:00Z",
          startTimeZone: "Asia/Ho_Chi_Minh",
        },
        {
          id: "b1",
          kind: "flight",
          title: "VN 123",
          provider: "Vietnam Airlines",
          startsAt: "2099-11-19T02:30:00Z",
          startTimeZone: "Asia/Ho_Chi_Minh",
        },
      ]),
    );
    await renderRouter(routes, { initialUrl: "/trips/t1/bookings" });
    expect(await screen.findByText("VN 123")).toBeTruthy();
    expect(screen.getByText("Vietnam Airlines")).toBeTruthy();
    expect(screen.getByText("No time set")).toBeTruthy();
    expect(screen.getByText(/9:30/)).toBeTruthy();
    const names = screen
      .getAllByRole("button", { name: /^(Flight|Train|Stay),/ })
      .map((b) => b.props.accessibilityLabel.split(",")[1].trim());
    expect(names).toEqual(["VN 123", "Night train", "Old Quarter hotel"]);
  });

  it("shows the empty state and hides Add for viewers", async () => {
    mockApi(base("viewer"));
    await renderRouter(routes, { initialUrl: "/trips/t1/bookings" });
    expect(await screen.findByText("No bookings yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a booking" })).toBeNull();
  });

  it("deletes a booking", async () => {
    const calls = mockApi({
      ...base("owner", [{ id: "b1", kind: "flight", title: "VN 123" }]),
      "DELETE /v1/trips/t1/bookings/b1": () => json(204),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/bookings" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Flight, VN 123/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Delete this booking" }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === "DELETE /v1/trips/t1/bookings/b1")).toBe(true),
    );
    await waitFor(() => expect(screen.queryByText("VN 123")).toBeNull());
  });
});

describe("Tickets on a booking", () => {
  const files = "/v1/trips/t1/bookings/b1/files";
  const booking = { id: "b1", kind: "train", title: "Night train" };
  const ticket = {
    id: "f1",
    name: "ticket.pdf",
    contentType: "application/pdf",
    size: 5000,
    createdBy: "u1",
    createdAt: "2026-12-22T10:00:00Z",
  };
  const openBooking = async () => {
    await renderRouter(routes, { initialUrl: "/trips/t1/bookings" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Train, Night train/ }));
  };
  const addPdf = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: "Add a ticket or pass" }));
    await fireEvent.press(screen.getByRole("button", { name: "A PDF" }));
  };

  it("uploads a PDF to its signed link and lists it, then deletes it", async () => {
    const calls = mockApi({
      ...base("owner", [booking]),
      [`GET ${files}`]: () => json(200, { files: [] }),
      [`POST ${files}`]: () =>
        json(201, {
          fileId: "f1",
          url: "https://upload.test/f1",
          method: "PUT",
          headers: { "Content-Type": "application/pdf" },
          expiresAt: "2099-01-01T00:00:00Z",
        }),
      [`POST ${files}/f1/done`]: () => json(200, ticket),
      [`GET ${files}/f1/download`]: () =>
        json(200, { url: "https://download.test/f1", expiresAt: "2099-01-01T00:00:00Z" }),
      [`DELETE ${files}/f1`]: () => json(204),
    });
    const browser = jest.spyOn(Linking, "openURL").mockResolvedValue();
    await openBooking();
    await addPdf();
    await fireEvent.press(await screen.findByRole("button", { name: /^ticket\.pdf/ }));
    expect(calls.find((c) => c.key === `POST ${files}`)?.body).toEqual({
      name: "ticket.pdf",
      contentType: "application/pdf",
      size: 5000,
    });
    expect(mockUpload).toHaveBeenCalledWith(
      "https://upload.test/f1",
      expect.objectContaining({ headers: { "Content-Type": "application/pdf" } }),
    );
    await waitFor(() => expect(browser).toHaveBeenCalledWith("https://download.test/f1"));
    await fireEvent.press(await screen.findByRole("button", { name: "Delete this file" }));
    await waitFor(() => expect(screen.queryByText("ticket.pdf")).toBeNull());
  });

  it("opens the paywall when the trip has its three files", async () => {
    mockApi({
      ...base("owner", [booking]),
      [`GET ${files}`]: () => json(200, { files: [ticket] }),
      [`POST ${files}`]: () => json(403, { code: "limit_reached", message: "x", feature: "files" }),
    });
    await openBooking();
    await addPdf();
    expect(
      await screen.findByText("Keep more files with the trip", {}, { timeout: 5000 }),
    ).toBeTruthy();
  });

  it("lets a viewer open files but not add or delete anything", async () => {
    mockApi({
      ...base("viewer", [booking]),
      [`GET ${files}`]: () => json(200, { files: [ticket] }),
    });
    await openBooking();
    expect(await screen.findByText("ticket.pdf")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a ticket or pass" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete this booking" })).toBeNull();
  });
});

describe("Add booking", () => {
  it("sends the start as a UTC instant in the trip's zone", async () => {
    const calls = mockApi({
      ...base(),
      "POST /v1/trips/t1/bookings": () => json(201, { id: "b1", kind: "flight", title: "VN 123" }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/add-booking" });
    await fireEvent.changeText(await screen.findByLabelText("Name"), "VN 123");
    await fireEvent.changeText(
      screen.getByLabelText("Airline, hotel or company"),
      "Vietnam Airlines",
    );
    await fireEvent.press(await screen.findByRole("button", { name: "Day: Pick a day" }));
    await turn("Day");
    await fireEvent.press(screen.getByRole("button", { name: "Start: Any time" }));
    await turn("Minute");
    await fireEvent.press(screen.getByRole("button", { name: "Save booking" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /v1/trips/t1/bookings")?.body).toEqual({
        kind: "flight",
        title: "VN 123",
        provider: "Vietnam Airlines",
        startsAt: "2099-11-20T02:05:00.000Z",
        startTimeZone: "Asia/Ho_Chi_Minh",
      }),
    );
  });

  it("asks for a name, and puts a time on the first day when no day is picked", async () => {
    mockApi(base());
    await renderRouter(routes, { initialUrl: "/trips/t1/add-booking" });
    await fireEvent.press(await screen.findByRole("button", { name: "Save booking" }));
    expect(await screen.findByText("Give the booking a name.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Start: Any time" }));
    expect(screen.getByRole("button", { name: /^Day 1: / })).toBeTruthy();
  });

  it("checks a flight's status, and says so when no provider is set up", async () => {
    let ok = true;
    mockApi({
      ...base("owner", [{ id: "b1", kind: "flight", title: "VN 123" }]),
      "GET /v1/trips/t1/bookings/b1/flight-status": () =>
        ok
          ? json(200, {
              state: "delayed",
              departure: {
                scheduled: "2099-11-19T02:30:00Z",
                estimated: "2099-11-19T03:15:00Z",
                gate: "B4",
              },
            })
          : json(503, { code: "unavailable", message: "x" }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/bookings" });
    await fireEvent.press(await screen.findByRole("button", { name: "Check flight status" }));
    expect(await screen.findByText("Delayed")).toBeTruthy();
    expect(screen.getByText(/Gate B4/)).toBeTruthy();
    ok = false;
    await fireEvent.press(screen.getByRole("button", { name: "Check flight status" }));
    expect(await screen.findByText("Live flight status is not available yet.")).toBeTruthy();
  });
});
