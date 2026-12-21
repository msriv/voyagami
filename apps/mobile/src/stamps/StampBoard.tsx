import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ScrollView, View } from "react-native";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { PhotoStamp } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { Card, Text } from "@/ui";
import { Icon, type IconName } from "@/ui/icons";

type Kind = "createTrip" | "inviteCrew" | "addPlaces" | "logExpense" | "writeJournal";

const icons: Record<Kind, IconName> = {
  createTrip: "flag",
  inviteCrew: "people",
  addPlaces: "pin",
  logExpense: "wallet",
  writeJournal: "book",
};

interface Stamp {
  kind: Kind;
  earned: boolean;
}

/**
 * The first five stamps, one for each part of the app. It lives on Home until all five are earned.
 * A stamp earned since the last look is announced to screen readers; nothing moves, so there is
 * no motion to tone down for reduce motion.
 */
export function StampBoard() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const [stamps, setStamps] = useState<Stamp[] | undefined>();
  const [news, setNews] = useState<Kind | undefined>();
  const seen = useRef<Set<Kind> | undefined>(undefined);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      api
        .unwrap(api.GET("/v1/me/stamps"))
        .then((r) => {
          if (!alive) return;
          const earned = new Set(r.stamps.filter((s) => s.earned).map((s) => s.kind));
          const fresh = [...earned].filter((k) => seen.current && !seen.current.has(k));
          seen.current = earned;
          setNews(fresh[0]);
          setStamps(r.stamps);
        })
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }, [api]),
  );

  if (!stamps || stamps.every((s) => s.earned)) return null;
  const count = stamps.filter((s) => s.earned).length;

  return (
    <Card style={{ gap: 10, paddingHorizontal: 0 }}>
      <View style={{ paddingHorizontal: 16, gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Text variant="bodyStrong" heading style={{ flex: 1 }}>
            {t("stamps.title")}
          </Text>
          <Text variant="caption">
            {t("stamps.count", { earned: count, total: stamps.length })}
          </Text>
        </View>
        <Text variant="caption">{t("stamps.intro")}</Text>
        {news ? (
          <Text variant="bodyStrong" accessibilityLiveRegion="polite" color="indigo">
            {t("stamps.earnedNow", { name: t(`stamps.kinds.${news}.title`) })}
          </Text>
        ) : null}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 4, gap: 4 }}
      >
        {stamps.map((s, i) => (
          <View
            key={s.kind}
            accessible
            accessibilityLabel={t(s.earned ? "stamps.rowEarned" : "stamps.rowOpen", {
              name: t(`stamps.kinds.${s.kind}.title`),
              hint: t(`stamps.kinds.${s.kind}.hint`),
            })}
            style={{ width: 92, alignItems: "center", gap: 8 }}
          >
            <View>
              <PhotoStamp
                photo={null}
                icon={icons[s.kind]}
                tint={s.earned ? (i % 2 ? colors.gold : colors.matcha) : colors.washi}
                size={76}
                tilt={i % 2 ? 4 : -4}
              />
              {s.earned ? (
                <View
                  style={{
                    position: "absolute",
                    right: -6,
                    bottom: -4,
                    width: 24,
                    height: 24,
                    borderRadius: 12,
                    backgroundColor: colors.success,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon name="check" size={14} color={colors.white} />
                </View>
              ) : null}
            </View>
            <Text variant="caption" color="ink" style={{ textAlign: "center" }}>
              {t(`stamps.kinds.${s.kind}.title`)}
            </Text>
          </View>
        ))}
      </ScrollView>
    </Card>
  );
}
