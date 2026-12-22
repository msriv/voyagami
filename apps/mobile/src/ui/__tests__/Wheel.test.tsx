import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";

import { ThemeProvider } from "@/theme";

import { Wheel } from "../Wheel";

const seen: number[] = [];
function Host() {
  const [index, setIndex] = useState(1);
  return (
    <Wheel
      label="Hour"
      options={["8", "9", "10", "11"]}
      index={index}
      step={2}
      onChange={(i) => {
        seen.push(i);
        setIndex(i);
      }}
    />
  );
}
const wheel = () => screen.getByRole("adjustable", { name: "Hour" });
const value = () => wheel().props.accessibilityValue.text;

describe("Wheel", () => {
  beforeEach(async () => {
    seen.length = 0;
    await render(<Host />, { wrapper: ThemeProvider });
  });

  it("takes the row that stops on the band", async () => {
    // Rows are 60 high here, because the test phone has text at 200%.
    const list = screen.getByText("8", { hidden: true });
    await fireEvent(list, "momentumScrollEnd", { nativeEvent: { contentOffset: { y: 130 } } });
    expect(value()).toBe("10");
    await fireEvent(list, "momentumScrollEnd", { nativeEvent: { contentOffset: { y: 9999 } } });
    expect(value()).toBe("11");
    expect(seen).toEqual([2, 3]);
  });

  it("moves by its step for screen readers and stops at the ends", async () => {
    const act = (actionName: string) =>
      fireEvent(wheel(), "accessibilityAction", { nativeEvent: { actionName } });
    await act("increment");
    expect(value()).toBe("11");
    await act("increment");
    expect(value()).toBe("11");
    await act("decrement");
    await act("decrement");
    expect(value()).toBe("8");
    expect(seen).toEqual([3, 1, 0]);
  });

  it("takes a pressed row", async () => {
    await fireEvent.press(screen.getByRole("button", { name: "10", hidden: true }));
    expect(value()).toBe("10");
  });
});
