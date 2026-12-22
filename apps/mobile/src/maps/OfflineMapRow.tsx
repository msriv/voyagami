import { formatBytes } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useState } from "react";

import { NetworkError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { usePlanGate } from "@/plans/usePlanGate";
import { useTheme } from "@/theme";
import { ListGroup, ListRow, Text } from "@/ui";

import { type OfflineMap, savedMaps, type SavedMap, saveMap } from "./offline";

/** Saves the maps of a trip's cities on the phone, and turns the saved map on and off. */
export function OfflineMapRow({
  tripId,
  saved,
  more,
  on,
  onSaved,
  onUse,
}: {
  tripId: string;
  /** The saved maps this trip has pins on. */
  saved: SavedMap[];
  /** True when the trip has pins no saved map covers. */
  more: boolean;
  on: boolean;
  onSaved: (all: SavedMap[]) => void;
  onUse: (on: boolean) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const gate = usePlanGate("offlineMaps", tripId);
  const locale = getLocales()[0]?.languageTag ?? "en";
  /** What can be saved, once asked, when there is more than one to choose from. */
  const [choices, setChoices] = useState<OfflineMap[] | undefined>();
  const [busy, setBusy] = useState<{ cityId?: string; percent: number } | undefined>();
  const [error, setError] = useState<string | undefined>();

  async function run(cityId: string | undefined, action: () => Promise<void>) {
    setBusy({ ...(cityId ? { cityId } : null), percent: 0 });
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "bookings.errors.offline" : "map.offline.error"));
    } finally {
      setBusy(undefined);
    }
  }

  async function save(map: OfflineMap) {
    await saveMap(map, (done) => setBusy({ cityId: map.cityId, percent: Math.round(done * 100) }));
    onSaved(savedMaps());
    onUse(true);
  }

  const ask = () =>
    run(undefined, async () => {
      const { maps } = await api.unwrap(
        api.GET("/v1/trips/{tripId}/offline-maps", { params: { path: { tripId } } }),
      );
      const left = maps.filter((m) => !saved.some((s) => s.cityId === m.cityId));
      const [only] = left;
      if (!only) setError(t("map.offline.none"));
      else if (left.length === 1) await save(only);
      else setChoices(left);
    });

  const saving = busy ? t("map.offline.saving", { percent: busy.percent }) : undefined;
  return (
    <>
      <ListGroup>
        {saved.length > 0 ? (
          <ListRow
            label={t("map.offline.use")}
            detail={t("map.offline.saved", {
              names: saved.map((s) => s.name).join(", "),
              size: formatBytes(
                saved.reduce((n, s) => n + s.size, 0),
                locale,
              ),
            })}
            icon="map"
            on={on}
            onPress={() => onUse(!on)}
          />
        ) : null}
        {more ? (
          <ListRow
            label={t(saved.length > 0 ? "map.offline.another" : "map.offline.save")}
            detail={saving ?? t("map.offline.saveHint")}
            icon="download"
            loading={busy !== undefined}
            onPress={() => gate.run(() => void ask())}
          />
        ) : null}
        {choices
          ?.filter((m) => !saved.some((s) => s.cityId === m.cityId))
          .map((m) => (
            <ListRow
              key={m.cityId}
              label={m.name}
              detail={busy?.cityId === m.cityId ? saving : formatBytes(m.size, locale)}
              icon="download"
              tint={colors.gold}
              loading={busy?.cityId === m.cityId}
              disabled={busy !== undefined}
              onPress={() => void run(m.cityId, () => save(m))}
            />
          ))}
      </ListGroup>
      {error ? (
        <Text color="vermilion" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </>
  );
}
