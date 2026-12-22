import { formatBytes } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useCallback, useEffect, useState } from "react";

import { useTranslation } from "@/i18n";
import { deleteSavedMaps, savedMaps } from "@/maps/offline";
import { useTheme } from "@/theme";
import { IconButton, ListRow } from "@/ui";
import { Icon } from "@/ui/icons";

import { failedWrites, pendingWrites } from "./queue";
import { localStore } from "./store";

/** Empties the saved copies of trips, but never changes waiting to send: those exist nowhere else. */
export async function clearSavedCopies() {
  const [waiting, refused] = await Promise.all([pendingWrites(), failedWrites()]);
  await localStore().clear();
  deleteSavedMaps();
  if (waiting.length > 0) await localStore().put("queue", waiting);
  if (refused.length > 0) await localStore().put("queue-failed", refused);
}

/** How much the phone keeps for offline use, with a way to clear it. Always free. */
export function SavedOnPhone() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [bytes, setBytes] = useState<number | undefined>();
  const locale = getLocales()[0]?.languageTag ?? "en";

  const read = useCallback(
    () =>
      void localStore()
        .sizeBytes()
        .then((n) => setBytes(savedMaps().reduce((sum, m) => sum + m.size, n))),
    [],
  );
  useEffect(read, [read]);

  return (
    <ListRow
      label={t("storage.title")}
      detail={`${
        bytes === undefined
          ? t("storage.loading")
          : t("storage.used", { size: formatBytes(bytes, locale) })
      }. ${t("storage.note")}`}
      icon="phone"
      tint={colors.gold}
      end={
        <IconButton
          accessibilityLabel={t("storage.clear")}
          onPress={() => void clearSavedCopies().then(read)}
        >
          <Icon name="trash" color={colors.ink} />
        </IconButton>
      }
    />
  );
}
