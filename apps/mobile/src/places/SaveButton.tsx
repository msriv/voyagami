import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { IconButton } from "@/ui";
import { Icon } from "@/ui/icons";

/** A bookmark that is filled while the trip keeps the place for later. */
export function SaveButton({
  name,
  saved,
  onPress,
}: {
  name: string;
  saved: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <IconButton
      accessibilityLabel={t("picks.save", { name })}
      accessibilityState={{ selected: saved }}
      variant={saved ? "primary" : "secondary"}
      onPress={onPress}
    >
      <Icon name="bookmark" color={saved ? colors.white : colors.ink} />
    </IconButton>
  );
}
