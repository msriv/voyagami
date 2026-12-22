import * as SecureStore from "expo-secure-store";

export const LOOKS = ["light", "dark", "system"] as const;
export type Look = (typeof LOOKS)[number];

const key = "voyagami.look";

/** The look the person chose on this phone. Light when they never chose. */
export async function loadLook(): Promise<Look> {
  const kept = await SecureStore.getItemAsync(key);
  return LOOKS.find((l) => l === kept) ?? "light";
}

export async function saveLook(look: Look): Promise<void> {
  await SecureStore.setItemAsync(key, look);
}
