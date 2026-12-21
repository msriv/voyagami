import { useEffect, useRef, type ReactNode } from "react";
import { Animated, Easing, type StyleProp, type ViewStyle } from "react-native";

import { useReducedMotion } from "./useReducedMotion";

export interface RiseInProps {
  children: ReactNode;
  /** Wait this long before rising, to stagger a list (index * 60 reads well). */
  delay?: number;
  style?: StyleProp<ViewStyle>;
}

/** Fades content in while it rises a few points. With reduce motion on it just shows. */
export function RiseIn({ children, delay = 0, style }: RiseInProps) {
  const reduceMotion = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: 360,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [progress, delay]);

  if (reduceMotion) return <Animated.View style={style}>{children}</Animated.View>;
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  return (
    <Animated.View style={[style, { opacity: progress, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

/** Goes from 0 to 1 and back for as long as it is on screen. Stays at the middle with reduce motion on. */
function useLoop(ms: number): Animated.Value {
  const reduceMotion = useReducedMotion();
  const t = useRef(new Animated.Value(0.5)).current;

  useEffect(() => {
    if (reduceMotion) {
      t.setValue(0.5);
      return;
    }
    const step = (toValue: number, duration: number) =>
      Animated.timing(t, {
        toValue,
        duration,
        easing: Easing.inOut(Easing.sin),
        useNativeDriver: true,
      });
    const loop = Animated.loop(
      Animated.sequence([step(1, ms / 2), step(0, ms), step(0.5, ms / 2)]),
    );
    loop.start();
    return () => loop.stop();
  }, [t, ms, reduceMotion]);

  return t;
}

export interface FloatProps {
  children: ReactNode;
  /** How far it tilts each way, in degrees. */
  tilt?: number;
  style?: StyleProp<ViewStyle>;
}

/** Gently bobs decoration up and down, like a paper plane on the air. Still with reduce motion on. */
export function Float({ children, tilt = 3, style }: FloatProps) {
  const t = useLoop(1400);
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [2, -2] });
  const rotate = t.interpolate({ inputRange: [0, 1], outputRange: [`${-tilt}deg`, `${tilt}deg`] });
  return (
    <Animated.View style={[style, { transform: [{ translateY }, { rotate }] }]}>
      {children}
    </Animated.View>
  );
}

/** Slides decoration slowly from side to side, like a van on a road. Still with reduce motion on. */
export function Drift({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useLoop(3600);
  const translateX = t.interpolate({ inputRange: [0, 1], outputRange: [-10, 10] });
  return <Animated.View style={[style, { transform: [{ translateX }] }]}>{children}</Animated.View>;
}
