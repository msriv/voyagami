import type { ReactNode } from "react";
import { View } from "react-native";

import { useTranslation } from "@/i18n";
import { PhotoCredits, PhotoStamp } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { Button, RiseIn, Scene, Text } from "@/ui";

import type { Find } from "./FindCard";

/** After the last card: what was kept, each with its day, one button to add it all, and another round. */
export function Finds({
  kept,
  added,
  busy,
  note,
  fix,
  remaining,
  onAdd,
  onPlan,
  onMore,
  onRestart,
}: {
  kept: Find[];
  /** Set once they are in the trip. */
  added: boolean;
  busy: boolean;
  note?: string | undefined;
  /** Goes with the note: the way to fix what it says. */
  fix?: ReactNode;
  /** Drafts left this month, -1 or undefined for no cap. */
  remaining?: number | undefined;
  onAdd: () => void;
  onPlan: () => void;
  onMore: () => void;
  onRestart: () => void;
}) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const days = [...kept].sort((a, b) => a.day - b.day);
  return (
    <View style={{ gap: 18 }}>
      <Text variant="display" heading style={{ fontSize: 34, lineHeight: 37 }}>
        {t(kept.length > 0 ? "ask.finds" : "ask.noFinds")}
      </Text>
      {kept.length === 0 ? (
        <View style={{ borderRadius: radius.card, overflow: "hidden" }}>
          <Scene name="road" height={150} ground={colors.washi} />
        </View>
      ) : (
        <View
          style={{
            backgroundColor: colors.surface,
            borderRadius: radius.card,
            padding: 16,
            gap: 16,
          }}
        >
          {days.map((find, i) => (
            <RiseIn key={find.placeId} delay={i * 60}>
              <View accessible style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
                <PhotoStamp photo={find.photo} icon="pin" size={74} tilt={i % 2 ? 4 : -4} />
                <View style={{ flex: 1 }}>
                  <Text variant="caption">
                    {[t("ask.day", { number: find.day }), find.city]
                      .filter(Boolean)
                      .join(t("ask.dot"))}
                  </Text>
                  <Text variant="bodyStrong">{find.name}</Text>
                  {find.story ? <Text variant="caption">{find.story.hook}</Text> : null}
                </View>
              </View>
            </RiseIn>
          ))}
        </View>
      )}
      {note ? <Text accessibilityLiveRegion="polite">{note}</Text> : null}
      {fix}
      {added ? (
        <Button label={t("ask.seePlan")} icon="calendar" fullWidth onPress={onPlan} />
      ) : kept.length > 0 ? (
        <Button
          label={t("ask.add", { count: kept.length })}
          icon="plus"
          fullWidth
          loading={busy}
          onPress={onAdd}
        />
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
        <Button
          label={t("ask.more")}
          icon="refresh"
          variant={kept.length > 0 ? "ghost" : "primary"}
          disabled={busy}
          onPress={onMore}
        />
        <Button label={t("ask.restart")} variant="ghost" disabled={busy} onPress={onRestart} />
      </View>
      {remaining !== undefined && remaining >= 0 ? (
        <Text variant="caption" style={{ textAlign: "center" }}>
          {t("ask.remaining", { count: remaining })}
        </Text>
      ) : null}
      <PhotoCredits photos={kept.map((x) => ({ name: x.name, photo: x.photo }))} />
    </View>
  );
}
