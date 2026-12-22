import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";

import { useTheme } from "@/theme";

import { Text } from "./Text";

/** Rows in view: the chosen one with one above and one below. */
const ROWS = 3;

export interface WheelProps {
  /** What the wheel sets, for screen readers. */
  label: string;
  options: string[];
  /** The place of the chosen option in `options`. */
  index: number;
  onChange: (index: number) => void;
  /** How many options a screen reader's swipe moves by. */
  step?: number;
  /** Its share of the row next to other wheels. */
  flex?: number;
}

/**
 * A list that scrolls under a fixed band; the option on the band is the chosen one. Pressing an option
 * brings it there. Screen readers get one adjustable control instead of every row.
 */
export function Wheel({ label, options, index, onChange, step = 1, flex = 1 }: WheelProps) {
  const { colors, hitArea } = useTheme();
  const { fontScale } = useWindowDimensions();
  const row = Math.max(hitArea.min, 30 * fontScale);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  // Where the list stands, or is on its way to. It leads while a finger moves it.
  const at = useRef(index);
  const [near, setNear] = useState(index);

  const go = (to: number, animated: boolean) => {
    at.current = to;
    setNear(to);
    scroller.current?.scrollTo({ y: to * row, animated });
  };

  useEffect(() => {
    if (at.current !== index) go(index, true);
    // `go` is left out: only a choice that changes from outside moves the list.
  }, [index]);

  const rowOf = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    Math.max(0, Math.min(options.length - 1, Math.round(e.nativeEvent.contentOffset.y / row)));
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const to = rowOf(e);
    at.current = to;
    setNear(to);
    if (to !== index) onChange(to);
  };
  const pick = (to: number) => {
    const next = Math.max(0, Math.min(options.length - 1, to));
    go(next, true);
    if (next !== index) onChange(next);
  };

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: options[index] ?? "" }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) =>
        pick(index + (e.nativeEvent.actionName === "increment" ? step : -step))
      }
      style={{ flex, height: row * ROWS, justifyContent: "center" }}
    >
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          height: row,
          borderRadius: 14,
          backgroundColor: colors.matcha,
        }}
      />
      <ScrollView
        ref={scroller}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={row}
        decelerationRate="fast"
        scrollEventThrottle={32}
        contentOffset={{ x: 0, y: at.current * row }}
        // Android can drop the first offset, because the rows are not laid out yet.
        onLayout={() => go(at.current, false)}
        onScroll={(e) => setNear(rowOf(e))}
        onScrollEndDrag={settle}
        onMomentumScrollEnd={settle}
        contentContainerStyle={{ paddingVertical: row }}
      >
        {options.map((o, i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={o}
            onPress={() => pick(i)}
            style={{ height: row, alignItems: "center", justifyContent: "center" }}
          >
            <Text
              variant={i === near ? "bodyStrong" : "body"}
              color={i === near ? "ink" : "muted"}
              numberOfLines={1}
            >
              {o}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
