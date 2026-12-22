import { View } from "react-native";
import { Marker, Polyline } from "react-native-maps";

import { useTheme } from "@/theme";
import { Text } from "@/ui";

import type { Pin } from "./mapPins";

export interface PlanPinsProps {
  /** In the order of the plan. */
  pins: Pin[];
  onPick?: (id: string) => void;
}

/**
 * Numbered pins and the route that joins them, for inside a MapView. A day's stops are joined by a
 * dashed line, and the way from one day to the next is thinner and lighter.
 */
export function PlanPins({ pins, onPick }: PlanPinsProps) {
  const { colors } = useTheme();
  return (
    <>
      {pins.slice(1).map((to, i) => {
        const from = pins[i] as Pin;
        const sameDay = from.date === to.date;
        return (
          <Polyline
            key={`${from.id}-${to.id}`}
            coordinates={[from, to].map((p) => ({ latitude: p.lat, longitude: p.lng }))}
            strokeColor={sameDay ? colors.ink : colors.muted}
            strokeWidth={sameDay ? 4 : 2}
            lineCap="round"
            lineDashPattern={sameDay ? [10, 8] : [4, 8]}
          />
        );
      })}
      {pins.map((p) => (
        <Marker
          key={p.id}
          coordinate={{ latitude: p.lat, longitude: p.lng }}
          anchor={{ x: 0.5, y: 0.5 }}
          title={`${p.number}. ${p.name}`}
          {...(onPick ? { onPress: () => onPick(p.id) } : null)}
        >
          <StopNumber n={p.number} size={32} />
        </Marker>
      ))}
    </>
  );
}

/** A stop's place in its day. The first one is vermilion, like the pin on the day's map. */
export function StopNumber({ n, size = 24 }: { n: number; size?: number }) {
  const { colors } = useTheme();
  const first = n === 1;
  return (
    <View
      style={{
        minWidth: size,
        minHeight: size,
        borderRadius: size,
        borderWidth: 2,
        borderColor: colors.white,
        backgroundColor: first ? colors.vermilion : colors.indigo,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text variant="caption" color={first ? "night" : "white"} style={{ fontWeight: "800" }}>
        {n}
      </Text>
    </View>
  );
}
