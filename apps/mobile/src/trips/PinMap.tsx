import { type ReactNode, useEffect, useState } from "react";
import { Modal, View } from "react-native";
import MapView from "react-native-maps";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, Ellipse, Path } from "react-native-svg";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Button, IconButton, Text } from "@/ui";
import { Icon } from "@/ui/icons";

import { regionFor } from "./mapPins";

export interface LatLng {
  lat: number;
  lng: number;
}

const PIN = 44;

/** A map with a drawn pin whose tip is on the middle of the map. The map moves, the pin does not. */
function UnderPin({ children, height }: { children: ReactNode; height?: number }) {
  const { colors } = useTheme();
  return (
    <View
      style={[{ backgroundColor: colors.matcha }, height === undefined ? { flex: 1 } : { height }]}
    >
      {children}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Svg width={PIN} height={PIN} viewBox="0 0 44 44" style={{ marginBottom: PIN - 6 }}>
          <Ellipse cx={22} cy={41} rx={7} ry={2.5} fill="rgba(20,22,27,0.25)" />
          <Path
            d="M22 41 C14 30 8 24 8 16 a14 14 0 0 1 28 0 C36 24 30 30 22 41z"
            fill={colors.vermilion}
          />
          <Circle cx={22} cy={16} r={5} fill={colors.white} />
        </Svg>
      </View>
    </View>
  );
}

/** Where a place is, as a small picture. */
export function PinPreview({ pin }: { pin: LatLng }) {
  const { scheme } = useTheme();
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <UnderPin height={130}>
        <MapView
          style={{ flex: 1 }}
          userInterfaceStyle={scheme}
          region={regionFor([pin])}
          scrollEnabled={false}
          zoomEnabled={false}
          toolbarEnabled={false}
        />
      </UnderPin>
    </View>
  );
}

export interface PinPickerProps {
  /** Where the map starts: the pin so far, or the other stops of the trip. */
  around: LatLng[];
  /** The place to look for when `around` is empty, such as the trip's city. */
  city: string | undefined;
  onPick: (pin: LatLng) => void;
  onClose: () => void;
}

/** A full screen map to move under a pin, so nobody has to know coordinates. */
export function PinPicker({ around, city, onPick, onClose }: PinPickerProps) {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const { api } = useAuth();
  const [start, setStart] = useState(around);
  const [looking, setLooking] = useState(around.length === 0 && Boolean(city));
  const [middle, setMiddle] = useState<LatLng | undefined>(
    around.length > 0 ? centreOf(around) : undefined,
  );

  useEffect(() => {
    if (!looking || !city) return;
    let live = true;
    api
      .unwrap(api.GET("/v1/places/search", { params: { query: { q: city } } }))
      .then(({ results }) => {
        const first = results[0];
        if (!live || !first) return;
        setStart([first]);
        setMiddle({ lat: first.lat, lng: first.lng });
      })
      .catch(() => undefined) // the map then opens on the whole world
      .finally(() => {
        if (live) setLooking(false);
      });
    return () => {
      live = false;
    };
  }, [api, city, looking]);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 20 }}>
          <IconButton
            accessibilityLabel={t("pinPicker.close")}
            variant="secondary"
            onPress={onClose}
          >
            <Icon name="close" color={colors.ink} />
          </IconButton>
          <View style={{ flex: 1 }}>
            <Text variant="title" heading>
              {t("pinPicker.title")}
            </Text>
            <Text variant="caption">{t("pinPicker.hint")}</Text>
          </View>
        </View>
        {looking ? (
          <Text color="muted" style={{ flex: 1, paddingHorizontal: 20 }}>
            {t("pinPicker.loading")}
          </Text>
        ) : (
          <UnderPin>
            <MapView
              style={{ flex: 1 }}
              userInterfaceStyle={scheme}
              toolbarEnabled={false}
              {...(start.length > 0 ? { initialRegion: regionFor(start) } : null)}
              onRegionChangeComplete={(r) => setMiddle({ lat: r.latitude, lng: r.longitude })}
            />
          </UnderPin>
        )}
        <View style={{ padding: 20 }}>
          <Button
            label={t("pinPicker.save")}
            icon="pin"
            fullWidth
            disabled={!middle}
            onPress={() => middle && onPick(middle)}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function centreOf(pins: LatLng[]): LatLng {
  const { latitude, longitude } = regionFor(pins);
  return { lat: latitude, lng: longitude };
}
