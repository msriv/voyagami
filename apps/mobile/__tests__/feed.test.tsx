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

const mockPicked = jest.fn();
const mockUpload = jest.fn();
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: mockPicked }));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  ImageManipulator: {
    manipulate: (uri: string) => {
      let side = "as it was";
      const context = {
        resize: (to: object) => {
          side = JSON.stringify(to);
          return context;
        },
        renderAsync: async () => ({ saveAsync: async () => ({ uri: `${uri} ${side}` }) }),
      };
      return context;
    },
  },
}));
jest.mock("expo-file-system", () => ({
  UploadType: { BINARY_CONTENT: 0 },
  File: function (mockUri: string) {
    return { upload: (url: string, options: object) => mockUpload(mockUri, url, options) };
  },
}));

beforeEach(() => {
  mockStore.clear();
  mockStore.set("voyagami.accessToken", "a");
  mockStore.set("voyagami.refreshToken", "r");
  mockStore.set("voyagami.onboarded", "1");
  mockPicked.mockReset();
  mockUpload.mockReset().mockResolvedValue({ status: 200, body: "", headers: {} });
});

const post = (id: string, more: object = {}) => ({
  id,
  authorName: "Asha",
  avatarSeed: `seed-${id}`,
  text: `Words of ${id}`,
  place: "Hanoi",
  photos: [],
  publishedAt: "2026-12-01T08:00:00Z",
  mine: false,
  ...more,
});

const press = async (name: string) =>
  act(async () => fireEvent.press(await screen.findByRole("button", { name })));

describe("Feed", () => {
  it("shows posts, reports one with a reason and blocks another person", async () => {
    let list = [post("p1"), post("p2", { authorName: "" }), post("p3", { mine: true })];
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "GET /v1/posts": () => json(200, { posts: list }),
      "POST /v1/posts/p1/report": () => json(204),
      "POST /v1/posts/p2/block": () => {
        list = list.filter((p) => p.id === "p3");
        return json(204);
      },
      "DELETE /v1/posts/p3": () => json(204),
    });
    await renderRouter(routes, { initialUrl: "/feed" });
    expect(await screen.findByText("Words of p1")).toBeTruthy();
    expect(screen.getByTestId("avatar-seed-p1", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getAllByText("A traveller")).toHaveLength(1);

    await act(async () =>
      fireEvent.press(
        screen.getAllByRole("button", { name: "More about the post by Asha" })[0] as never,
      ),
    );
    await press("Report this post");
    await press("Spam or a scam");
    await waitFor(() => expect(screen.queryByText("Words of p1")).toBeNull());
    expect(calls.find((c) => c.key === "POST /v1/posts/p1/report")?.body).toEqual({
      reason: "spam",
    });

    await press("More about the post by A traveller");
    await press("Block this person");
    await waitFor(() => expect(screen.queryByText("Words of p2")).toBeNull());

    // Your own post can be deleted, after a second press, and not reported.
    await press("More about the post by Asha");
    expect(screen.queryByRole("button", { name: "Report this post" })).toBeNull();
    await press("Delete my post");
    expect(calls.some((c) => c.key.startsWith("DELETE"))).toBe(false);
    await press("Yes, delete it");
    await waitFor(() => expect(screen.queryByText("Words of p3")).toBeNull());
  });

  it("says so when the feed is empty or cannot load", async () => {
    let answer = () => json(503, { code: "unavailable", message: "off" });
    mockApi({ "GET /v1/me": () => json(200, { id: "u1" }), "GET /v1/posts": () => answer() });
    await renderRouter(routes, { initialUrl: "/feed" });
    expect(await screen.findByText("We couldn't load the feed.")).toBeTruthy();
    answer = () => json(200, { posts: [] });
    await press("Try again");
    expect(await screen.findByText("Be the first")).toBeTruthy();
  });
});

describe("Share", () => {
  const draft = {
    postId: "d1",
    uploads: [1, 2].map((n) => ({
      url: `https://bucket.test/${n}`,
      headers: { "Content-Type": "image/jpeg", "x-goog-content-length-range": "0,8" },
      expiresAt: "2099-01-01T00:00:00Z",
    })),
  };

  it("asks for the rules once, then uploads small copies and shares", async () => {
    mockPicked.mockResolvedValue({
      assets: [
        { uri: "wide", width: 4000, height: 3000 },
        { uri: "small", width: 800, height: 600 },
      ],
    });
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1", displayName: "Asha" }),
      "GET /v1/posts": () => json(200, { posts: [post("d1", { mine: true })] }),
      "POST /v1/posts": () => json(201, draft),
      "POST /v1/posts/d1/publish": () => json(200, { published: true }),
    });
    const view = await renderRouter(routes, {
      initialUrl: "/share?text=Egg%20coffee&place=Hanoi",
    });
    await press("I agree to these rules");
    expect(await localStore().get("feedRules")).toBe(1);
    expect(screen.getByDisplayValue("Egg coffee")).toBeTruthy();
    await press("Add photos");
    expect(await screen.findByLabelText("Photo 2")).toBeTruthy();
    // The name comes from the profile, so there is nothing to type.
    expect(screen.getByText("Sharing as Asha")).toBeTruthy();
    expect(screen.queryByLabelText("Your name")).toBeNull();
    await press("Share with everyone");
    await waitFor(() => expect(view.getPathname()).toBe("/feed"));

    expect(calls.find((c) => c.key === "POST /v1/posts")?.body).toEqual({
      text: "Egg coffee",
      place: "Hanoi",
      photos: 2,
      rulesVersion: 1,
    });
    expect(mockUpload.mock.calls.map((c) => c.slice(0, 2))).toEqual([
      ['wide {"width":1600}', "https://bucket.test/1"],
      ["small as it was", "https://bucket.test/2"],
    ]);
    expect(mockUpload.mock.calls[0]?.[2]).toMatchObject({
      httpMethod: "PUT",
      headers: draft.uploads[0]?.headers,
    });
  });

  it("explains a rejected photo, and retries a check that could not run without a new upload", async () => {
    await localStore().put("feedRules", 1);
    mockPicked.mockResolvedValue({ assets: [{ uri: "one", width: 10, height: 10 }] });
    let result = () => json(503, { code: "unavailable", message: "down" });
    const calls = mockApi({
      "GET /v1/me": () => json(200, { id: "u1" }),
      "POST /v1/posts": () => json(201, { ...draft, uploads: draft.uploads.slice(0, 1) }),
      "POST /v1/posts/d1/publish": () => result(),
    });
    await renderRouter(routes, { initialUrl: "/share" });
    await press("Share with everyone");
    expect(await screen.findByText("Add a photo or write a line first.")).toBeTruthy();
    await press("Add photos");
    await screen.findByLabelText("Photo 1");
    await press("Share with everyone");
    expect(await screen.findByText(/nothing was shared. Try again/)).toBeTruthy();

    result = () => json(200, { published: false, reason: "private", photo: 1 });
    await press("Share with everyone");
    expect(await screen.findByText(/^Photo 1: This shows private details/)).toBeTruthy();
    expect(calls.filter((c) => c.key === "POST /v1/posts")).toHaveLength(1);
    expect(mockUpload).toHaveBeenCalledTimes(1);

    // The server deleted that draft, so the next try starts a new one.
    await press("Share with everyone");
    await waitFor(() => expect(calls.filter((c) => c.key === "POST /v1/posts")).toHaveLength(2));
  });
});
