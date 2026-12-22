import { pickPhotos } from "@/feed/photos";

/** The largest PDF the API reads. */
const MAX_BYTES = 4 * 1024 * 1024;

export type TicketFile = { pdfBase64: string } | { jpegBase64: string };

/** Lets the person pick a PDF. Undefined when they pick none; "tooBig" when we can't send it. */
export async function pickTicketPdf(): Promise<TicketFile | "tooBig" | undefined> {
  // Loaded only now, like the photo picker, so tests and older builds can do without it.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File } = require("expo-file-system") as typeof import("expo-file-system");
  const { result, canceled } = await File.pickFileAsync({ mimeTypes: ["application/pdf"] });
  if (canceled || !result) return undefined;
  if (result.size > MAX_BYTES) return "tooBig";
  return { pdfBase64: await result.base64() };
}

/** Lets the person pick one picture of a ticket and makes a smaller JPEG of it. */
export async function pickTicketPhoto(): Promise<TicketFile | undefined> {
  const [uri] = (await pickPhotos(1)) ?? [];
  if (!uri) return undefined;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File } = require("expo-file-system") as typeof import("expo-file-system");
  return { jpegBase64: await new File(uri).base64() };
}

/** The largest file a booking keeps. The server refuses more. */
const MAX_KEPT_BYTES = 20 * 1024 * 1024;

export interface PickedFile {
  uri: string;
  /** Empty for a photo, which has no name of its own. */
  name: string;
  contentType: "application/pdf" | "image/jpeg";
  size: number;
}

/** Lets the person pick a PDF or a picture to keep. Undefined when they pick none. */
export async function pickFile(kind: "pdf" | "photo"): Promise<PickedFile | "tooBig" | undefined> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File } = require("expo-file-system") as typeof import("expo-file-system");
  let picked: PickedFile;
  if (kind === "pdf") {
    const { result, canceled } = await File.pickFileAsync({ mimeTypes: ["application/pdf"] });
    if (canceled || !result) return undefined;
    // The server takes names of up to 200 characters.
    const name = result.name.slice(-200);
    picked = { uri: result.uri, name, contentType: "application/pdf", size: result.size };
  } else {
    const [uri] = (await pickPhotos(1)) ?? [];
    if (!uri) return undefined;
    picked = { uri, name: "", contentType: "image/jpeg", size: new File(uri).size };
  }
  return picked.size > MAX_KEPT_BYTES ? "tooBig" : picked;
}
