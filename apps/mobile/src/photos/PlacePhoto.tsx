import { useState, type ReactNode } from "react";
import { Image, Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { ListGroup, ListRow, Scene, type SceneName, Sheet, Text, WaveEdge } from "@/ui";
import { Icon, type IconName } from "@/ui/icons";

import type { Photo } from "./useCityPhotos";

export interface PlacePhotoProps {
  /** Undefined while we do not know yet, null when there is none. */
  photo: Photo | null | undefined;
  height: number;
  /** Up to about half the screen wide. It loads the 330 px copy, not the 960 px one. */
  small?: boolean;
  /** Drawn when there is no photo, or it cannot load. */
  fallback?: SceneName;
  /** The colour below. With it the bottom edge is a wave that runs into the page. */
  ground?: string;
  /** Set to false where the credit is shown another way. It must be reachable on the same screen. */
  credit?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** A photo of a place. It keeps its height from the start, so nothing jumps when the photo arrives. */
export function PlacePhoto({
  photo,
  height,
  small = false,
  fallback = "bay",
  ground,
  credit = true,
  style,
}: PlacePhotoProps) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState<string | undefined>();
  const uri = photo ? (small ? photo.smallUrl : photo.url) : undefined;
  const drawn = photo === null || (uri !== undefined && uri === failed);
  return (
    <View
      style={[
        { height, overflow: "hidden", backgroundColor: drawn ? undefined : colors.matcha },
        style,
      ]}
    >
      {drawn ? (
        <Scene name={fallback} height={height} {...(ground ? { ground } : null)} />
      ) : uri ? (
        <Image
          key={uri}
          source={{ uri }}
          onError={() => setFailed(uri)}
          accessibilityIgnoresInvertColors
          style={{ width: "100%", height }}
        />
      ) : null}
      {ground && !drawn ? <WaveEdge color={ground} height={18} /> : null}
      {photo && !drawn && credit ? <PhotoCredit photo={photo} bottom={ground ? 12 : 0} /> : null}
    </View>
  );
}

/** A small "i" in the corner of a photo. Pressing it opens who took the photo, and leaves the photo whole. */
export function PhotoCredit({ photo, bottom = 0 }: { photo: Photo; bottom?: number }) {
  const { t } = useTranslation();
  const { colors, hitArea } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 0, right: 0, bottom, alignItems: "flex-end" }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("photos.credit", { credit: photo.attribution })}
        onPress={() => setOpen(true)}
        style={{
          minWidth: hitArea.min,
          minHeight: hitArea.min,
          alignItems: "flex-end",
          justifyContent: "flex-end",
        }}
      >
        {/* White in both looks, as a photo is the same in both, so the "i" is dark in both. */}
        <View style={{ margin: 8, borderRadius: 11, backgroundColor: "rgba(255,255,255,0.85)" }}>
          <Svg width={22} height={22} viewBox="0 0 22 22">
            <Path d="M11 10 V15" stroke={colors.night} strokeWidth={2.2} strokeLinecap="round" />
            <Circle cx={11} cy={6.8} r={1.4} fill={colors.night} />
          </Svg>
        </View>
      </Pressable>
      <CreditSheet open={open} onClose={() => setOpen(false)} title={t("photos.one")}>
        <ListRow icon="camera" label={photo.attribution} />
      </CreditSheet>
    </View>
  );
}

function CreditSheet(p: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Sheet
      visible={p.open}
      onClose={p.onClose}
      title={p.title}
      closeLabel={t("photos.close")}
      closeIcon={<Icon name="close" color={colors.ink} />}
    >
      <ListGroup>{p.children}</ListGroup>
    </Sheet>
  );
}

/** The outline of a postage stamp: a rectangle with half circles bitten out of every edge. */
function stampOutline(w: number, h: number): string {
  const side = (length: number) => {
    const n = Math.round(length / 7);
    return { n, step: length / n };
  };
  const across = side(w);
  const down = side(h);
  const bites = (n: number, step: number, dx: number, dy: number) => {
    const gap = step * 0.22;
    const bite = step - gap * 2;
    const arc = `l${dx * gap} ${dy * gap} a${bite / 2} ${bite / 2} 0 0 0 ${dx * bite} ${dy * bite} l${dx * gap} ${dy * gap}`;
    return Array.from({ length: n }, () => arc).join(" ");
  };
  return `M0 0 ${bites(across.n, across.step, 1, 0)} ${bites(down.n, down.step, 0, 1)} ${bites(across.n, across.step, -1, 0)} ${bites(down.n, down.step, 0, -1)} Z`;
}

export interface PhotoStampProps {
  photo: Photo | null | undefined;
  /** Shown when there is no photo. */
  icon: IconName;
  /** The colour behind the icon. */
  tint?: string;
  size?: number;
  /** Degrees. Stamps in a list look stuck on by hand when neighbours tilt different ways. */
  tilt?: number;
}

/**
 * A place as a postage stamp: its photo, or its icon when it has none. Decoration next to the place's
 * name. The screen must show the credits with PhotoCredits.
 */
export function PhotoStamp({ photo, icon, tint, size = 64, tilt = 0 }: PhotoStampProps) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState<string | undefined>();
  const uri = photo?.smallUrl;
  const width = Math.round(size * 0.86);
  const inset = 5;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width, height: size, transform: [{ rotate: `${tilt}deg` }] }}
    >
      <Svg width={width} height={size} style={{ position: "absolute" }}>
        <Path d={stampOutline(width, size)} fill={colors.white} stroke={colors.chipOff} />
      </Svg>
      <View
        style={{
          position: "absolute",
          top: inset,
          left: inset,
          right: inset,
          bottom: inset,
          backgroundColor: tint ?? colors.matcha,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {uri && uri !== failed ? (
          <Image
            source={{ uri }}
            onError={() => setFailed(uri)}
            accessibilityIgnoresInvertColors
            style={{ width: width - inset * 2, height: size - inset * 2 }}
          />
        ) : (
          <Icon name={icon} size={Math.round(size * 0.36)} color={colors.ink} />
        )}
      </View>
    </View>
  );
}

/** One quiet line that opens the credits of all the small photos on a screen. */
export function PhotoCredits({
  photos,
}: {
  photos: { name: string; photo: Photo | null | undefined }[];
}) {
  const { t } = useTranslation();
  const { hitArea } = useTheme();
  const [open, setOpen] = useState(false);
  const shown = photos.filter(
    (p, i): p is { name: string; photo: Photo } =>
      Boolean(p.photo) && photos.findIndex((q) => q.photo?.url === p.photo?.url) === i,
  );
  if (shown.length === 0) return null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("photos.credits")}
        onPress={() => setOpen(true)}
        style={{ alignSelf: "center", minHeight: hitArea.min, justifyContent: "center" }}
      >
        <Text variant="caption" style={{ textDecorationLine: "underline" }}>
          {t("photos.credits")}
        </Text>
      </Pressable>
      <CreditSheet open={open} onClose={() => setOpen(false)} title={t("photos.credits")}>
        {shown.map((p) => (
          <ListRow key={p.photo.url} icon="camera" label={p.name} detail={p.photo.attribution} />
        ))}
      </CreditSheet>
    </>
  );
}
