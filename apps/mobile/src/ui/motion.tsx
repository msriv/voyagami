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

/** Gently bobs decoration up and down, like a paper plane on the air. Still with reduce motion on. */
export function Float({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduceMotion = useReducedMotion();
  const t = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) return;
    const ease = Easing.inOut(Easing.sin);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: 1400, easing: ease, useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 1400, easing: ease, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [t, reduceMotion]);

  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [0, -4] });
  const rotate = t.interpolate({ inputRange: [0, 1], outputRange: ["-3deg", "3deg"] });
  return (
    <Animated.View
      style={[style, reduceMotion ? null : { transform: [{ translateY }, { rotate }] }]}
    >
      {children}
    </Animated.View>
  );
}
