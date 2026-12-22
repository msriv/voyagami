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

const flight = { kind: "flight", title: "VN 123", provider: "Vietnam Airlines" };
const stay = { kind: "stay", title: "Old Quarter hotel" };

const paste = async (text = "Your booking is confirmed") => {
  await renderRouter(routes, { initialUrl: "/trips/t1/import-booking" });
  await fireEvent.press(await screen.findByRole("button", { name: /^Paste the text/ }));
  await fireEvent.changeText(screen.getByLabelText("Confirmation text"), text);
  await fireEvent.press(screen.getByRole("button", { name: "Find bookings" }));
};

const mockPdf = jest.fn<Promise<unknown>, []>();
jest.mock("@/bookings/files", () => ({
  pickTicketPdf: () => mockPdf(),
  pickTicketPhoto: () => Promise.resolve(undefined),
}));

describe("Import bookings", () => {
  it("shows what was found and adds only the ticked ones", async () => {
    const calls = mockApi({
      "POST /v1/trips/t1/bookings/import": () =>
        json(200, {
          candidates: [
            { booking: flight, confidence: 0.9 },
            { booking: stay, confidence: 0.3 },
          ],
        }),
      "POST /v1/trips/t1/bookings": () => json(201, { id: "b1", ...flight }),
    });
    await paste();
    expect(await screen.findByText("VN 123")).toBeTruthy();
    expect(screen.getAllByText(/^We weren't sure about this one/)).toHaveLength(1);
    await fireEvent.press(screen.getByRole("button", { name: "Include Old Quarter hotel" }));
    await fireEvent.press(screen.getByRole("button", { name: "Add 1 booking" }));
    await waitFor(() =>
      expect(
        calls.filter((c) => c.key === "POST /v1/trips/t1/bookings").map((c) => c.body),
      ).toEqual([flight]),
    );
    expect(calls.find((c) => c.key === "POST /v1/trips/t1/bookings/import")?.body).toEqual({
      text: "Your booking is confirmed",
    });
  });

  it("says so when nothing was found", async () => {
    mockApi({ "POST /v1/trips/t1/bookings/import": () => json(200, { candidates: [] }) });
    await paste();
    expect(await screen.findByText(/couldn't find a booking in that text/)).toBeTruthy();
  });

  it("explains when importing is switched off", async () => {
    mockApi({
      "POST /v1/trips/t1/bookings/import": () =>
        json(503, { code: "unavailable", message: "off", requestId: "r" }),
    });
    await paste();
    expect(await screen.findByText(/Importing isn't available/)).toBeTruthy();
  });

  it("asks for text first", async () => {
    mockApi({});
    await renderRouter(routes, { initialUrl: "/trips/t1/import-booking" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Paste the text/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Find bookings" }));
    expect(await screen.findByText("Paste some text first.")).toBeTruthy();
  });

  it("reads a PDF, leaves out one that is there already, and lets a reading be corrected", async () => {
    mockPdf.mockResolvedValueOnce({ pdfBase64: "JVBERg==" });
    const at = "2099-11-19T03:00:00Z";
    const calls = mockApi({
      "GET /v1/trips/t1/bookings": () =>
        json(200, { bookings: [{ id: "b0", ...stay, startsAt: at }] }),
      "POST /v1/trips/t1/bookings/import": () =>
        json(200, {
          candidates: [
            { booking: { ...stay, startsAt: at }, confidence: 0.9 },
            { booking: flight, confidence: 0.4 },
          ],
        }),
      "POST /v1/trips/t1/bookings": () => json(201, { id: "b1", ...flight }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/import-booking" });
    await fireEvent.press(await screen.findByRole("button", { name: /^Upload a PDF/ }));
    expect(await screen.findByText(/^Looks like one you already have/)).toBeTruthy();
    expect(screen.getByText("We couldn't read when it starts.")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Correct VN 123" }));
    await fireEvent.changeText(screen.getByLabelText("Name"), "VN 124");
    await fireEvent.press(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText(/^We weren't sure/)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Add 1 booking" }));
    await waitFor(() =>
      expect(
        calls.filter((c) => c.key === "POST /v1/trips/t1/bookings").map((c) => c.body),
      ).toEqual([{ ...flight, title: "VN 124" }]),
    );
  });

  it("offers the other ways when a file can't be read, and stays put when none is picked", async () => {
    mockPdf.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ pdfBase64: "JVBERg==" });
    const calls = mockApi({
      "POST /v1/trips/t1/bookings/import": () => json(200, { candidates: [] }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1/import-booking" });
    const pdf = await screen.findByRole("button", { name: /^Upload a PDF/ });
    await fireEvent.press(pdf);
    expect(calls.some((c) => c.key.startsWith("POST"))).toBe(false);
    await fireEvent.press(pdf);
    expect(await screen.findByText(/^We couldn't read a booking in that one/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Type it in/ })).toBeTruthy();
  });

  describe("from a forwarded email", () => {
    const at = "2099-11-19T03:00:00Z";
    const mail = {
      id: "m1",
      from: "asha@example.com",
      receivedAt: "2099-11-01T03:00:00Z",
      candidates: [
        { booking: { ...flight, startsAt: at }, confidence: 0.9 },
        { booking: stay, confidence: 0.9 },
      ],
    };
    const box = { name: "k7m2", address: "k7m2@mail.example", mails: [mail] };
    const open = () => renderRouter(routes, { initialUrl: "/trips/t1/import-booking" });

    it("adds what was kept of it in one go", async () => {
      const calls = mockApi({
        "GET /v1/me/booking-mail": () => json(200, box),
        "GET /v1/trips/t1/bookings": () => json(200, { bookings: [] }),
        "POST /v1/trips/t1/bookings/from-mail": () => json(201, { bookings: [] }),
      });
      await open();
      await fireEvent.press(await screen.findByRole("button", { name: /^VN 123, Old Quarter/ }));
      expect(screen.getByText(/came by email from asha@example.com/)).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: "Include Old Quarter hotel" }));
      await fireEvent.press(screen.getByRole("button", { name: "Add 1 booking" }));
      await waitFor(() =>
        expect(calls.find((c) => c.key === "POST /v1/trips/t1/bookings/from-mail")?.body).toEqual({
          mailId: "m1",
          bookings: [{ ...flight, startsAt: at }],
        }),
      );
      expect(calls.some((c) => c.key === "POST /v1/trips/t1/bookings")).toBe(false);
    });

    it("removes one with nothing in it", async () => {
      const calls = mockApi({
        "GET /v1/me/booking-mail": () =>
          json(200, { ...box, mails: [{ ...mail, candidates: [] }] }),
        "DELETE /v1/me/booking-mail/m1": () => json(204),
      });
      await open();
      await fireEvent.press(
        await screen.findByRole("button", { name: /^We couldn't read a booking in this one/ }),
      );
      expect(screen.queryByRole("button", { name: /^Add/ })).toBeNull();
      await fireEvent.press(screen.getByRole("button", { name: "Remove this email" }));
      expect(await screen.findByRole("button", { name: /^Upload a PDF/ })).toBeTruthy();
      expect(screen.queryByText("From your email")).toBeNull();
      expect(calls.some((c) => c.key === "DELETE /v1/me/booking-mail/m1")).toBe(true);
    });

    it("shows the person's address, and asks before changing it", async () => {
      const calls = mockApi({
        "GET /v1/me/booking-mail": () => json(200, { ...box, mails: [] }),
        "POST /v1/me/booking-mail/address": () =>
          json(200, { ...box, address: "new1@mail.example", mails: [] }),
      });
      await open();
      await fireEvent.press(await screen.findByRole("button", { name: /^Forward an email/ }));
      expect(screen.getByText("k7m2@mail.example")).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: /^Get a new address/ }));
      expect(calls.some((c) => c.key.startsWith("POST"))).toBe(false);
      await fireEvent.press(screen.getByRole("button", { name: /^Yes, change my address/ }));
      expect(await screen.findByText("new1@mail.example")).toBeTruthy();
    });

    it("offers no address while there is none", async () => {
      mockApi({ "GET /v1/me/booking-mail": () => json(200, { name: "k7m2", mails: [] }) });
      await open();
      await screen.findByRole("button", { name: /^Upload a PDF/ });
      expect(screen.queryByRole("button", { name: /^Forward an email/ })).toBeNull();
    });
  });
});
