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
