import { covers, deleteSavedMaps, savedMaps, saveMap, tilePath } from "./offline";

// A phone's folders in memory: path -> bytes.
const mockDisk = new Map<string, Uint8Array>();
const mockPack = { bytes: new Uint8Array() };
jest.mock("expo-file-system", () => {
  const join = (parts: (string | { uri: string })[]) =>
    parts.map((p) => (typeof p === "string" ? p : p.uri)).join("/");
  const text = (b: Uint8Array) => new TextDecoder().decode(b);
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return [...mockDisk.keys()].some((k) => k.startsWith(`${this.uri}/`));
    }
    create() {}
    delete() {
      for (const k of [...mockDisk.keys()]) if (k.startsWith(`${this.uri}/`)) mockDisk.delete(k);
    }
    list() {
      const names = [...mockDisk.keys()]
        .filter((k) => k.startsWith(`${this.uri}/`))
        .map((k) => k.slice(this.uri.length + 1).split("/")[0] as string);
      return [...new Set(names)].map((n) => new Directory(this, n));
    }
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    static downloadFileAsync(_url: string, to: File) {
      mockDisk.set(to.uri, mockPack.bytes);
      return Promise.resolve(to);
    }
    get exists() {
      return mockDisk.has(this.uri);
    }
    delete() {
      mockDisk.delete(this.uri);
    }
    textSync() {
      return text(mockDisk.get(this.uri) as Uint8Array);
    }
    write(content: string | Uint8Array) {
      mockDisk.set(
        this.uri,
        typeof content === "string" ? new TextEncoder().encode(content) : content,
      );
      return Promise.resolve();
    }
    open() {
      const all = mockDisk.get(this.uri) as Uint8Array;
      let at = 0;
      return {
        close: () => undefined,
        readBytes: (n: number) => Promise.resolve(all.slice(at, (at += n))),
      };
    }
  }
  return {
    Directory,
    File,
    Paths: { document: { uri: "file:///doc" }, cache: { uri: "file:///cache" } },
  };
});

const bounds = [105.7, 20.9, 106, 21.1];
/** The same bytes as pack() in infra/scripts/render-offline-maps.py. */
function pack(tiles: [number, number, number, string][]) {
  const head = JSON.stringify({
    minZoom: 10,
    maxZoom: 16,
    bounds,
    tiles: tiles.map(([z, x, y, png]) => [z, x, y, png.length]),
  });
  const size = [24, 16, 8, 0].map((s) => (head.length >> s) & 255);
  return new Uint8Array([
    ...size,
    ...new TextEncoder().encode(head + tiles.map((t) => t[3]).join("")),
  ]);
}
const hanoi = {
  cityId: "hanoi",
  name: "Hanoi",
  size: 100,
  url: "https://x.test/hanoi.pack",
  expiresAt: "2099-01-01T00:00:00Z",
};

describe("offline maps", () => {
  beforeEach(() => mockDisk.clear());

  it("unpacks a map into one picture per tile and finds it again", async () => {
    mockPack.bytes = pack([
      [10, 1, 2, "first"],
      [16, 3, 4, "second one"],
    ]);
    await saveMap(hanoi, () => undefined);
    const read = (path: string) => new TextDecoder().decode(mockDisk.get(path));
    expect(read("file:///doc/maps/hanoi/10/1/2.png")).toBe("first");
    expect(read("file:///doc/maps/hanoi/16/3/4.png")).toBe("second one");
    const [map] = savedMaps();
    expect(map).toMatchObject({ cityId: "hanoi", name: "Hanoi", size: 100, maxZoom: 16 });
    expect(map?.path).toBe("/doc/maps/hanoi/{z}/{x}/{y}.png");
    // The download itself is not kept as well.
    expect([...mockDisk.keys()].some((k) => k.startsWith("file:///cache"))).toBe(false);
    if (!map) throw new Error("no map");
    expect(covers(map, { lat: 21.03, lng: 105.85 })).toBe(true);
    expect(covers(map, { lat: 15.88, lng: 108.33 })).toBe(false);
    deleteSavedMaps();
    expect(savedMaps()).toEqual([]);
  });

  it("does not count a map whose unpacking stopped halfway", async () => {
    mockPack.bytes = new Uint8Array([0, 0, 0, 2, 123, 123]);
    await expect(saveMap(hanoi, () => undefined)).rejects.toThrow();
    expect(savedMaps()).toEqual([]);
  });

  it("reads Expo Go's folder, whose own name has a % in it", () => {
    expect(tilePath("file:///data/ExperienceData/%2540me%252Fapp/maps/hue/")).toBe(
      "/data/ExperienceData/%40me%2Fapp/maps/hue/{z}/{x}/{y}.png",
    );
  });
});
