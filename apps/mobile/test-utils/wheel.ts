import { fireEvent, screen } from "expo-router/testing-library";

/** Turns a wheel one step, as a screen reader does. Its field must be open. */
export async function turn(name: string, actionName: "increment" | "decrement" = "increment") {
  await fireEvent(screen.getByRole("adjustable", { name }), "accessibilityAction", {
    nativeEvent: { actionName },
  });
}
