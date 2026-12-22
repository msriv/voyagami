import { useState } from "react";
import { Pressable, View } from "react-native";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Button, Input, RiseIn, Scene, Text, useLargeText } from "@/ui";

import { IDEAS } from "./ideas";

/** Where Ask starts: ideas to tap, and a box for the person's own words. */
export function IdeaPicker({ onAsk }: { onAsk: (prompt: string) => void }) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const large = useLargeText();
  const [words, setWords] = useState("");
  const [empty, setEmpty] = useState(false);
  return (
    <View style={{ gap: 18 }}>
      <Text variant="display" heading style={{ fontSize: 34, lineHeight: 37 }}>
        {t("ask.mood")}
      </Text>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "space-between",
          rowGap: 14,
        }}
      >
        {IDEAS.map((idea, i) => (
          <RiseIn key={idea.key} delay={i * 50} style={{ width: large ? "100%" : "48%" }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t(`ask.ideas.${idea.key}.title`)}. ${t(`ask.ideas.${idea.key}.line`)}`}
              onPress={() => onAsk(t(`ask.ideas.${idea.key}.prompt`))}
              style={({ pressed }) => ({
                flexGrow: 1,
                borderRadius: radius.card,
                overflow: "hidden",
                backgroundColor: colors[idea.tint],
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Scene
                name={idea.scene}
                height={92}
                ground={colors.surface}
                style={{ backgroundColor: colors[idea.tint] }}
              />
              <View
                style={{
                  flexGrow: 1,
                  backgroundColor: colors.surface,
                  paddingHorizontal: 14,
                  paddingTop: 4,
                  paddingBottom: 14,
                }}
              >
                <Text variant="bodyStrong">{t(`ask.ideas.${idea.key}.title`)}</Text>
                <Text variant="caption">{t(`ask.ideas.${idea.key}.line`)}</Text>
              </View>
            </Pressable>
          </RiseIn>
        ))}
      </View>
      <View style={{ gap: 12 }}>
        <Input
          label={t("ask.label")}
          hint={t("ask.hint")}
          error={empty ? t("ask.empty") : undefined}
          value={words}
          onChangeText={(v) => {
            setWords(v);
            setEmpty(false);
          }}
          multiline
          maxLength={1000}
        />
        <Button
          label={t("ask.go")}
          icon="sparkle"
          fullWidth
          onPress={() => (words.trim() ? onAsk(words.trim()) : setEmpty(true))}
        />
      </View>
    </View>
  );
}
