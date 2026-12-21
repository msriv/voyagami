import type { IconName } from "@/ui/icons";

const icons: Record<string, IconName> = {
  food: "food",
  sights: "camera",
  activity: "ticket",
  shopping: "bag",
  stay: "bed",
  transport: "car",
  flight: "plane",
  train: "train",
  bus: "car",
  other: "star",
};

/** The icon for a kind of stop, booking or expense. Anything else gets `fallback`. */
export const kindIcon = (kind: string | undefined, fallback: IconName = "star"): IconName =>
  icons[kind ?? ""] ?? fallback;
