import { useMemo } from "react";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import qrcode from "qrcode-generator";

import { useTheme } from "@/theme";

/** A link as a QR code, drawn on the phone. */
export function QrCode({
  value,
  label,
  size = 220,
}: {
  value: string;
  label: string;
  size?: number;
}) {
  const { colors } = useTheme();
  const { side, d } = useMemo(() => {
    const qr = qrcode(0, "M"); // 0 picks the smallest size that fits
    qr.addData(value);
    qr.make();
    const side = qr.getModuleCount();
    let d = "";
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    }
    return { side, d };
  }, [value]);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ padding: 16, borderRadius: 24, alignSelf: "center", backgroundColor: colors.white }}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${side} ${side}`}>
        <Path d={d} fill={colors.night} />
      </Svg>
    </View>
  );
}
