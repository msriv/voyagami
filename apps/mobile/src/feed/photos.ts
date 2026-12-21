/** The longest side of a shared photo, in pixels. Enough for a phone screen, small enough to upload anywhere. */
const LONGEST = 1600;

/**
 * Lets the person pick photos and makes a smaller JPEG copy of each, turned the right way up and
 * without the camera's own data (where and when it was taken). Returns the copies' file addresses,
 * or undefined when this build has no photo picker.
 */
export async function pickPhotos(limit: number): Promise<string[] | undefined> {
  let Picker: typeof import("expo-image-picker");
  let Manipulator: typeof import("expo-image-manipulator");
  try {
    // Loaded only now so a build made before these modules were added shows a message instead of crashing.
    /* eslint-disable @typescript-eslint/no-require-imports */
    Picker = require("expo-image-picker") as typeof Picker;
    Manipulator = require("expo-image-manipulator") as typeof Manipulator;
    /* eslint-enable @typescript-eslint/no-require-imports */
  } catch {
    return undefined;
  }
  const picked = await Picker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    orderedSelection: true,
    exif: false,
  });
  const out: string[] = [];
  // Some Android pickers ignore the limit.
  for (const a of (picked.assets ?? []).slice(0, limit)) {
    const image = Manipulator.ImageManipulator.manipulate(a.uri);
    if (Math.max(a.width, a.height) > LONGEST)
      image.resize(a.width >= a.height ? { width: LONGEST } : { height: LONGEST });
    const saved = await (
      await image.renderAsync()
    ).saveAsync({
      compress: 0.8,
      format: Manipulator.SaveFormat.JPEG,
    });
    out.push(saved.uri);
  }
  return out;
}

/** Sends one photo to its signed link. The headers are part of the signature, so they go exactly as given. */
export async function uploadPhoto(uri: string, url: string, headers: Record<string, string>) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File, UploadType } = require("expo-file-system") as typeof import("expo-file-system");
  const { status } = await new File(uri).upload(url, {
    httpMethod: "PUT",
    uploadType: UploadType.BINARY_CONTENT,
    headers,
  });
  if (status !== 200) throw new Error(`photo upload answered ${status}`);
}
