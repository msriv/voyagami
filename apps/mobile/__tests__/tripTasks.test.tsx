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

describe("Trip checklist", () => {
  it("lists, ticks, adds and deletes", async () => {
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      "GET /v1/trips/t1/tasks": () =>
        json(200, { tasks: [{ id: "k1", title: "Book SIM", done: false }] }),
      "PATCH /v1/trips/t1/tasks/k1": () => json(200, { id: "k1", title: "Book SIM", done: true }),
      "POST /v1/trips/t1/tasks": () => json(201, { id: "k2", title: "Buy adapter", done: false }),
      "DELETE /v1/trips/t1/tasks/k1": () => json(204),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    const box = await screen.findByRole("checkbox", { name: "Book SIM" });
    expect(box.props.accessibilityState.checked).toBe(false);

    await fireEvent.press(box);
    expect(
      screen.getByRole("checkbox", { name: "Book SIM" }).props.accessibilityState.checked,
    ).toBe(true);
    await waitFor(() =>
      expect(calls.find((c) => c.key === "PATCH /v1/trips/t1/tasks/k1")?.body).toEqual({
        done: true,
      }),
    );

    await fireEvent.changeText(screen.getByLabelText("New item"), "Buy adapter");
    await fireEvent.press(screen.getByRole("button", { name: "Add to the checklist" }));
    expect(await screen.findByRole("checkbox", { name: "Buy adapter" })).toBeTruthy();
    expect(calls.find((c) => c.key === "POST /v1/trips/t1/tasks")?.body).toEqual({
      title: "Buy adapter",
    });

    await fireEvent.press(screen.getByRole("button", { name: "Who and when for Book SIM" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Delete Book SIM" }));
    expect(screen.queryByRole("checkbox", { name: "Book SIM" })).toBeNull();
  });

  it("puts a tick back and says why when the server says no", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      "GET /v1/trips/t1/tasks": () =>
        json(200, { tasks: [{ id: "k1", title: "Book SIM", done: false }] }),
      "PATCH /v1/trips/t1/tasks/k1": () => json(500, { code: "internal", message: "x" }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await fireEvent.press(await screen.findByRole("checkbox", { name: "Book SIM" }));
    expect(await screen.findByText("Something went wrong. Try again.")).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: "Book SIM" }).props.accessibilityState.checked,
    ).toBe(false);
  });

  it("is read-only for viewers", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u2" }),
      "GET /v1/trips/t1": () => json(200, trip("viewer")),
      "GET /v1/trips/t1/tasks": () =>
        json(200, { tasks: [{ id: "k1", title: "Book SIM", done: false }] }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    const box = await screen.findByRole("checkbox", { name: "Book SIM" });
    expect(box.props.accessibilityState.disabled).toBe(true);
    expect(screen.queryByLabelText("New item")).toBeNull();
    expect(screen.queryByRole("button", { name: "Who and when for Book SIM" })).toBeNull();
  });

  const members = (...people: [string, string][]) => ({
    "GET /v1/trips/t1/members": () =>
      json(200, {
        members: people.map(([uid, displayName]) => ({
          uid,
          displayName,
          role: "editor",
          status: "active",
        })),
      }),
  });

  it("gives a job to someone and sets its day", async () => {
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("owner")),
      ...members(["u1", "Asha"], ["u2", "Ben"]),
      "GET /v1/trips/t1/tasks": () =>
        json(200, { tasks: [{ id: "k1", title: "Book SIM", done: false, dueOn: "2099-11-10" }] }),
      "PATCH /v1/trips/t1/tasks/k1": () => json(200, { id: "k1", title: "Book SIM", done: false }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await fireEvent.press(await screen.findByRole("button", { name: "Who and when for Book SIM" }));
    await fireEvent.press(await screen.findByRole("radio", { name: "Ben" }));
    await fireEvent.press(screen.getByRole("button", { name: /10 Nov|Nov 10/ }));
    await fireEvent.press(
      await screen.findByRole("button", { name: /Nov 12,? 2099|12 Nov,? 2099/ }),
    );
    await waitFor(() =>
      expect(calls.filter((c) => c.key.startsWith("PATCH")).map((c) => c.body)).toEqual([
        { assigneeUid: "u2" },
        { dueOn: "2099-11-12" },
      ]),
    );
    await fireEvent.press(screen.getAllByRole("button", { name: "Close" })[0] as never);
    expect(screen.getByRole("checkbox", { name: /^Book SIM, Ben, Due .*12/ })).toBeTruthy();
  });

  it("lists what is mine and what is done, and says when a day has passed", async () => {
    mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/trips/t1": () => json(200, trip("viewer")),
      ...members(["u1", "Asha"], ["u2", "Ben"]),
      "GET /v1/trips/t1/tasks": () =>
        json(200, {
          tasks: [
            { id: "k1", title: "Book SIM", done: false, assigneeUid: "u1", dueOn: "2020-01-02" },
            { id: "k2", title: "Buy adapter", done: true },
            { id: "k3", title: "Pack scarves", done: false, assigneeUid: "u2" },
          ],
        }),
    });
    await renderRouter(routes, { initialUrl: "/trips/t1" });
    await fireEvent.press(await screen.findByRole("button", { name: "Mine · 1" }));
    // Mine to do, so I can tick it even though I only view the trip.
    const mine = screen.getByRole("checkbox", { name: /^Book SIM, Asha, Was due/ });
    expect(mine.props.accessibilityState.disabled).toBe(false);
    expect(screen.queryByText("Pack scarves")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Done · 1" }));
    expect(screen.getByText("Buy adapter")).toBeTruthy();
    expect(screen.queryByText("Book SIM")).toBeNull();
  });
});
