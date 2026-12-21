import { useWindowDimensions } from "react-native";

/** True when the person reads at 150% or more. Side by side things then go under each other. */
export function useLargeText(): boolean {
  return useWindowDimensions().fontScale >= 1.5;
}
