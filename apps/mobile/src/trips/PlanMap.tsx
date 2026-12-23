import { View } from "react-native";
import { Marker, Polyline } from "react-native-maps";

import { useTheme } from "@/theme";
import { Text } from "@/ui";
import { Icon } from "@/ui/icons";

import type { Pin, PinGroup } from "./mapPins";

export interface PlanPinsProps {
  /** In the order of the plan. */
  pins: Pin[];
  onPick?: (id: string) => void;
  /** The same pins with those that overlap joined. Without it every pin stands alone. */
  groups?: PinGroup[];
  onOpen?: (group: PinGroup) => void;
}

/** The size of a pin at the usual text size. */
export const PIN = 32;

/**
 * Numbered pins and the route that joins them, for inside a MapView. A day's stops are joined by a
 * dashed line, and the way from one day to the next is thinner and lighter.
 */
export function PlanPins({ pins, onPick, groups, onOpen }: PlanPinsProps) {
  const { colors } = useTheme();
  const drawn = groups ?? pins.map((p) => ({ pins: [p], lat: p.lat, lng: p.lng }));
  const at = new Map(drawn.flatMap((g) => g.pins.map((p) => [p.id, g] as const)));
  return (
    <>
      {pins.slice(1).map((to, i) => {
        const from = pins[i] as Pin;
        const ends = [at.get(from.id) ?? from, at.get(to.id) ?? to];
        if (ends[0] === ends[1]) return null;
        const sameDay = from.date === to.date;
        return (
          <Polyline
            key={`${from.id}-${to.id}`}
            coordinates={ends.map((p) => ({ latitude: p.lat, longitude: p.lng }))}
            strokeColor={sameDay ? colors.ink : colors.muted}
            strokeWidth={sameDay ? 4 : 2}
            lineCap="round"
            lineDashPattern={sameDay ? [10, 8] : [4, 8]}
          />
        );
      })}
      {drawn.map((g) => {
        const p = g.pins[0] as Pin;
        const alone = g.pins.length === 1;
        const id = g.pins.map((x) => x.id).join(" ");
        const press = alone ? onPick && (() => onPick(p.id)) : onOpen && (() => onOpen(g));
        return (
          <Marker
            key={id}
            identifier={id}
            coordinate={{ latitude: g.lat, longitude: g.lng }}
            anchor={{ x: 0.5, y: 0.5 }}
            {...(alone ? { title: `${p.number}. ${p.name}` } : null)}
            {...(press ? { onPress: press } : null)}
          >
            {alone ? <StopNumber n={p.number} size={PIN} /> : <PinCount n={g.pins.length} />}
          </Marker>
        );
      })}
    </>
  );
}

/** How many places a joined pin holds. The pin and the colour tell it from a stop's number. */
function PinCount({ n }: { n: number }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        minHeight: PIN,
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
        paddingHorizontal: 7,
        borderRadius: PIN,
        borderWidth: 2,
        borderColor: colors.white,
        backgroundColor: colors.goldBright,
      }}
    >
      <Icon name="pin" size={14} color={colors.night} />
      <Text variant="caption" color="night" style={{ fontWeight: "800" }}>
        {n}
      </Text>
    </View>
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
