import type { SceneName } from "@/ui";

/** Starter ideas to tap in place of an empty box. The words are in i18n under ask.ideas. */
export const IDEAS = [
  { key: "surprise", scene: "balloon", tint: "gold" },
  { key: "strange", scene: "memories", tint: "matcha" },
  { key: "secrets", scene: "vault", tint: "matcha" },
  { key: "outside", scene: "camp", tint: "gold" },
  { key: "rain", scene: "inn", tint: "gold" },
  { key: "eat", scene: "market", tint: "matcha" },
] as const satisfies readonly { key: string; scene: SceneName; tint: "gold" | "matcha" }[];

export type IdeaKey = (typeof IDEAS)[number]["key"];

export const isIdea = (key: string | undefined): key is IdeaKey => IDEAS.some((i) => i.key === key);
