/** The longest side of a shared photo, in pixels. Enough for a phone screen, small enough to upload anywhere. */
const LONGEST = 1600;

/** A receipt is long with small print, so it keeps more. Still well under what the API reads. */
export const RECEIPT_LONGEST = 2600;

/**
 * Lets the person pick photos and makes a smaller JPEG copy of each, turned the right way up and
 * without the camera's own data (where and when it was taken). Returns the copies' file addresses,
 * or undefined when this build has no photo picker. `camera` takes one new photo instead, and answers
 * "denied" when the phone does not let the app use the camera.
 */
export async function pickPhotos(
  limit: number,
  options?: { camera?: false; longest?: number },
): Promise<string[] | undefined>;
export async function pickPhotos(
  limit: number,
  options: { camera: boolean; longest?: number },
): Promise<string[] | "denied" | undefined>;
export async function pickPhotos(
  limit: number,
  { camera = false, longest = LONGEST }: { camera?: boolean; longest?: number } = {},
): Promise<string[] | "denied" | undefined> {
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
  if (camera && !(await Picker.requestCameraPermissionsAsync()).granted) return "denied";
  const picked = camera
    ? await Picker.launchCameraAsync({ mediaTypes: ["images"], exif: false })
    : await Picker.launchImageLibraryAsync({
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
    if (Math.max(a.width, a.height) > longest)
      image.resize(a.width >= a.height ? { width: longest } : { height: longest });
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
