import { Pressable, View } from "react-native";
import MapView from "react-native-maps";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { IconButton, Scene, Text } from "@/ui";
import { Icon } from "@/ui/icons";

import { mapPins, regionFor } from "./mapPins";
import { PlanPins } from "./PlanMap";
import type { Stop } from "./stops";

const HEIGHT = 250;
/** How far the plan below comes up over the map. */
export const PLAN_OVERLAP = 28;

export interface DayMapProps {
  stops: Stop[];
  /** Undefined when the trip has no days yet. */
  date: string | undefined;
  onBack: () => void;
  onOpen: () => void;
}

/**
 * The top of the itinerary: the chosen day on a map, or a drawing of the same height when none of its
 * stops has a pin. It is a picture to press, not a map to move, so it never holds on to a scroll.
 */
export function DayMap({ stops, date, onBack, onOpen }: DayMapProps) {
  const { t } = useTranslation();
  const { colors, radius, scheme } = useTheme();
  const pins = date ? mapPins(stops, [date]) : [];
  return (
    <View style={{ height: HEIGHT, overflow: "hidden" }}>
      {pins.length > 0 ? (
        <>
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ flex: 1, backgroundColor: colors.matcha }}
          >
            <MapView
              style={{ flex: 1 }}
              userInterfaceStyle={scheme}
              region={regionFor(pins)}
              mapPadding={{ top: 56, right: 12, bottom: PLAN_OVERLAP + 6, left: 12 }}
              scrollEnabled={false}
              zoomEnabled={false}
              rotateEnabled={false}
              pitchEnabled={false}
              toolbarEnabled={false}
            >
              <PlanPins pins={pins} />
            </MapView>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("itinerary.openMap")}
            onPress={onOpen}
            style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
          >
            <View
              style={{
                position: "absolute",
                top: 16,
                right: 20,
                minHeight: 44,
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingHorizontal: 16,
                borderRadius: radius.pill,
                backgroundColor: colors.surface,
              }}
            >
              <Icon name="map" size={18} color={colors.ink} />
              <Text variant="bodyStrong">{t("itinerary.fullMap")}</Text>
            </View>
          </Pressable>
        </>
      ) : (
        <Scene name="road" height={HEIGHT - PLAN_OVERLAP} />
      )}
      <View style={{ position: "absolute", top: 16, left: 20 }}>
        <IconButton accessibilityLabel={t("itinerary.back")} variant="secondary" onPress={onBack}>
          <Icon name="back" color={colors.ink} />
        </IconButton>
      </View>
    </View>
  );
}
