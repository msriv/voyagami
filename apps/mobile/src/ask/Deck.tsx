import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  PanResponder,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { IconButton, Text, useLargeText, useReducedMotion } from "@/ui";
import { Icon, type IconName } from "@/ui/icons";

import { CardBack, type Find, FindCard } from "./FindCard";

/** Let go beyond this many points, or with a flick, and the card is kept or skipped. */
const FAR = 110;
const FLICK = 0.7;

/**
 * The places Ask found, one card at a time. Swipe right to keep and left to skip, or use the buttons,
 * which do the same. The wild card comes last and face down.
 */
export function Deck({
  finds,
  onDone,
}: {
  finds: Find[];
  /** Called after the last card with the places that were kept, in the order they were shown. */
  onDone: (kept: Find[]) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [turned, setTurned] = useState(false);
  const x = useRef(new Animated.Value(0)).current;
  const turn = useRef(new Animated.Value(1)).current;
  const leaving = useRef(false);

  const at = answers.length;
  const find = finds[at];
  const next = finds[at + 1];
  const hidden = Boolean(find?.wildCard) && !turned;
  const name = hidden ? t("ask.wildCard") : (find?.name ?? "");
  const photoHeight = Math.round(Math.min(Math.max(height * 0.34, 200), 340));

  // The place of the card goes back to the middle only once the next card is in it, or the old one would flash by.
  useLayoutEffect(() => {
    x.setValue(0);
    leaving.current = false;
  }, [at, x]);

  function decide(keep: boolean) {
    if (leaving.current || hidden || !find) return;
    const settle = () => {
      const all = [...answers, keep];
      if (all.length === finds.length) onDone(finds.filter((_, i) => all[i]));
      else setAnswers(all);
    };
    if (reduceMotion) return settle();
    leaving.current = true;
    Animated.timing(x, {
      toValue: (keep ? 1 : -1) * width * 1.3,
      duration: 220,
      useNativeDriver: false,
    }).start(settle);
  }

  function turnOver() {
    if (reduceMotion) return setTurned(true);
    const half = (toValue: number) =>
      Animated.timing(turn, { toValue, duration: 150, useNativeDriver: false });
    half(0).start(() => {
      setTurned(true);
      half(1).start();
    });
  }

  // The responder is made once, so it reads the newest decide through a ref.
  const latest = useRef(decide);
  latest.current = decide;
  const still = useRef(hidden);
  still.current = hidden;
  const pan = useMemo(
    () =>
      PanResponder.create({
        // Up and down belongs to the scroll view; only a clear sideways move is a swipe.
        onMoveShouldSetPanResponder: (_e, g) =>
          !still.current &&
          !leaving.current &&
          Math.abs(g.dx) > 10 &&
          Math.abs(g.dx) > 1.5 * Math.abs(g.dy),
        onPanResponderMove: (_e, g) => x.setValue(g.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_e, g) => {
          const flicked = Math.abs(g.vx) > FLICK && Math.sign(g.vx) === Math.sign(g.dx);
          if (Math.abs(g.dx) > FAR || flicked) latest.current(g.dx > 0);
          else Animated.spring(x, { toValue: 0, useNativeDriver: false }).start();
        },
        onPanResponderTerminate: () => x.setValue(0),
      }),
    [x],
  );

  if (!find) return null;
  const rotate = x.interpolate({ inputRange: [-width, width], outputRange: ["-14deg", "14deg"] });
  const shown = (from: number, to: number) =>
    x.interpolate({
      inputRange: from < to ? [from, to] : [to, from],
      outputRange: from < to ? [0, 1] : [1, 0],
      extrapolate: "clamp",
    });

  return (
    <View style={{ flex: 1 }}>
      <Progress at={at} total={finds.length} label={name} />
      <ScrollView
        key={at} // every card starts at its top
        contentContainerStyle={{ padding: 20, paddingTop: 12, paddingBottom: 28 }}
      >
        <View>
          {next ? <Behind find={next} photoHeight={photoHeight} /> : null}
          <Animated.View
            {...pan.panHandlers}
            accessibilityRole="none" // only a surface to swipe: the buttons below do the same
            style={{ transform: [{ translateX: x }, { rotate }, { scaleX: turn }] }}
          >
            {hidden ? (
              <CardBack onTurn={turnOver} height={photoHeight + 200} />
            ) : (
              <FindCard find={find} photoHeight={photoHeight} />
            )}
            <Verdict
              word={t("ask.keep")}
              side="left"
              color={colors.goldBright}
              opacity={shown(20, FAR)}
            />
            <Verdict
              word={t("ask.skip")}
              side="right"
              color={colors.white}
              opacity={shown(-20, -FAR)}
            />
          </Animated.View>
        </View>
      </ScrollView>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 22,
          paddingTop: 10,
          paddingBottom: insets.bottom + 14,
        }}
      >
        <Round
          icon="close"
          word={t("ask.skip")}
          label={t("ask.skipLabel", { name })}
          fill={colors.surface}
          disabled={hidden}
          onPress={() => decide(false)}
        />
        <IconButton
          accessibilityLabel={t("ask.undo")}
          disabled={at === 0}
          onPress={() => {
            if (leaving.current) return;
            setTurned(false);
            setAnswers(answers.slice(0, -1));
          }}
          style={{ marginBottom: 22 }}
        >
          <Icon name="refresh" size={20} color={at === 0 ? colors.muted : colors.ink} />
        </IconButton>
        <Round
          icon="heart"
          word={t("ask.keep")}
          label={t("ask.keepLabel", { name })}
          fill={colors.vermilion}
          disabled={hidden}
          onPress={() => decide(true)}
        />
      </View>
    </View>
  );
}

function Progress({ at, total, label }: { at: number; total: number; label: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={t("ask.progress", { number: at + 1, total, name: label })}
      style={{ flexDirection: "row", gap: 5, paddingHorizontal: 20, paddingTop: 4 }}
    >
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            height: 5,
            borderRadius: 3,
            backgroundColor: i <= at ? colors.indigo : colors.chipOff,
          }}
        />
      ))}
    </View>
  );
}

/** The next card, peeking out from under this one. It loads its photo before its turn. */
function Behind({ find, photoHeight }: { find: Find; photoHeight: number }) {
  const { colors, radius } = useTheme();
  const large = useLargeText();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: -16,
        borderRadius: radius.card + 6,
        overflow: "hidden",
        backgroundColor: find.wildCard ? colors.indigo : colors.surface,
        // A tall card at large text would swing far out to the side.
        transform: [{ scale: 0.95 }, { rotate: large ? "0deg" : "1.6deg" }],
      }}
    >
      {find.wildCard ? null : <FindCard find={find} photoHeight={photoHeight} />}
    </View>
  );
}

/** The word stamped on a card while it is dragged. */
function Verdict({
  word,
  side,
  color,
  opacity,
}: {
  word: string;
  side: "left" | "right";
  color: string;
  opacity: Animated.AnimatedInterpolation<number>;
}) {
  const { colors } = useTheme();
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 34,
        [side]: 24,
        opacity,
        backgroundColor: color,
        borderWidth: 3,
        borderColor: colors.night,
        borderRadius: 12,
        paddingHorizontal: 16,
        paddingVertical: 6,
        transform: [{ rotate: side === "left" ? "-12deg" : "12deg" }],
      }}
    >
      <Text variant="display" color="night">
        {word}
      </Text>
    </Animated.View>
  );
}

function Round({
  icon,
  word,
  label,
  fill,
  disabled,
  onPress,
}: {
  icon: IconName;
  word: string;
  label: string;
  fill: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        alignItems: "center",
        gap: 4,
        opacity: disabled ? 0.35 : pressed ? 0.8 : 1,
      })}
    >
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 32,
          backgroundColor: fill,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={icon} size={28} color={fill === colors.vermilion ? colors.night : colors.ink} />
      </View>
      <Text variant="caption" color="ink">
        {word}
      </Text>
    </Pressable>
  );
}
