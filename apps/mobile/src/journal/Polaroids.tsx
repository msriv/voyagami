import { Image, View } from "react-native";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { IconButton, WashiTape } from "@/ui";
import { Icon } from "@/ui/icons";

export interface JournalPicture {
  /** Set once the photo is stored. */
  id?: string;
  uri: string;
}

const TILTS = [-3, 3, 2, -2, -3, 2];

/** Photos of a journal day as taped polaroids, two to a row. With `onRemove` each can be taken off. */
export function Polaroids({
  pictures,
  onRemove,
}: {
  pictures: JournalPicture[];
  onRemove?: ((picture: JournalPicture) => void) | undefined;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  if (pictures.length === 0) return null;
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "center",
        rowGap: 14,
        paddingVertical: 10,
      }}
    >
      {pictures.map((p, i) => (
        <View
          key={p.id ?? p.uri}
          style={{
            width: pictures.length === 1 ? "72%" : "49%",
            padding: 9,
            paddingBottom: 26,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            transform: [{ rotate: `${TILTS[i % TILTS.length]}deg` }],
          }}
        >
          <Image
            source={{ uri: p.uri }}
            accessible
            accessibilityRole="image"
            accessibilityLabel={t("journal.photo", { n: i + 1 })}
            accessibilityIgnoresInvertColors
            style={{ width: "100%", aspectRatio: 1, backgroundColor: colors.matcha }}
          />
          {i % 2 === 0 ? (
            <WashiTape
              width={64}
              height={18}
              style={{ position: "absolute", top: -8, right: 18 }}
            />
          ) : null}
          {onRemove ? (
            <IconButton
              accessibilityLabel={t("journal.removePhoto", { n: i + 1 })}
              variant="secondary"
              style={{ position: "absolute", top: 2, left: 2 }}
              onPress={() => onRemove(p)}
            >
              <Icon name="close" size={18} color={colors.ink} />
            </IconButton>
          ) : null}
        </View>
      ))}
    </View>
  );
}
