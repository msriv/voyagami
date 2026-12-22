import type { components } from "@voyagami/api-client";

export type OfflineMap = components["schemas"]["OfflineMap"];

/** A city's map kept on this phone. */
export interface SavedMap {
  cityId: string;
  name: string;
  size: number;
  minZoom: number;
  maxZoom: number;
  /** West, south, east, north. */
  bounds: [number, number, number, number];
  /** What LocalTile reads: a plain path, not an address. */
  path: string;
}

/** The start of a pack; infra/scripts/render-offline-maps.py writes it. */
interface PackHead {
  minZoom: number;
  maxZoom: number;
  bounds: [number, number, number, number];
  tiles: [z: number, x: number, y: number, bytes: number][];
}

/** Undefined in a build made before the module was added. */
function files(): typeof import("expo-file-system") | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-file-system") as typeof import("expo-file-system");
  } catch {
    return undefined;
  }
}

/**
 * The folder's own path for `{z}/{x}/{y}`. Expo Go's folder has a % in its name, which its address
 * writes as %25, so the address is decoded once.
 */
export const tilePath = (uri: string) =>
  `${decodeURIComponent(uri.replace(/^file:\/\//, "")).replace(/\/$/, "")}/{z}/{x}/{y}.png`;

/** The maps kept on this phone. A map counts once its `map.json` is there, which is written last. */
export function savedMaps(): SavedMap[] {
  const fs = files();
  if (!fs) return [];
  const root = new fs.Directory(fs.Paths.document, "maps");
  if (!root.exists) return [];
  return root.list().flatMap((d) => {
    const about = new fs.File(d, "map.json");
    if (!(d instanceof fs.Directory) || !about.exists) return [];
    return [{ ...(JSON.parse(about.textSync()) as SavedMap), path: tilePath(d.uri) }];
  });
}

/** Downloads a city's map and unpacks it. `onProgress` gets 0 to 1. */
export async function saveMap(map: OfflineMap, onProgress: (done: number) => void) {
  const fs = files();
  if (!fs) throw new Error("this build cannot save files");
  const pack = new fs.File(fs.Paths.cache, `${map.cityId}.pack`);
  const dir = new fs.Directory(fs.Paths.document, "maps", map.cityId);
  try {
    await fs.File.downloadFileAsync(map.url, pack, {
      idempotent: true,
      onProgress: (p) => onProgress((0.7 * p.bytesWritten) / map.size),
    });
    if (dir.exists) dir.delete();
    dir.create({ intermediates: true });
    const from = pack.open();
    try {
      const size = await from.readBytes(4);
      const length = new DataView(size.buffer, size.byteOffset).getUint32(0);
      const head = JSON.parse(new TextDecoder().decode(await from.readBytes(length))) as PackHead;
      const folders = new Set<string>();
      for (const [i, [z, x, y, bytes]] of head.tiles.entries()) {
        const folder = new fs.Directory(dir, `${z}`, `${x}`);
        if (!folders.has(folder.uri)) {
          folder.create({ intermediates: true, idempotent: true });
          folders.add(folder.uri);
        }
        await new fs.File(folder, `${y}.png`).write(await from.readBytes(bytes));
        if (i % 20 === 0) onProgress(0.7 + (0.3 * i) / head.tiles.length);
      }
      const { minZoom, maxZoom, bounds } = head;
      const { cityId, name } = map;
      await new fs.File(dir, "map.json").write(
        JSON.stringify({ cityId, name, size: map.size, minZoom, maxZoom, bounds }),
      );
    } finally {
      from.close();
    }
  } finally {
    if (pack.exists) pack.delete();
  }
}

/** Removes every saved map. */
export function deleteSavedMaps() {
  const fs = files();
  if (!fs) return;
  const root = new fs.Directory(fs.Paths.document, "maps");
  if (root.exists) root.delete();
}

/** True when the pin is on the map. */
export const covers = ({ bounds: [w, s, e, n] }: SavedMap, p: { lat: number; lng: number }) =>
  p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n;
