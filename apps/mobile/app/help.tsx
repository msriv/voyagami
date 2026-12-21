import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { diagnostics } from "@/help/diagnostics";
import { HELP_ARTICLES, type HelpArticleId } from "@/help/articles";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Button, Card, ListGroup, ScreenHeader, Text } from "@/ui";
import { Icon } from "@/ui/icons";

const supportEmail = (): string | undefined =>
  (Constants.expoConfig?.extra?.supportEmail as string | undefined) ||
  process.env.EXPO_PUBLIC_SUPPORT_EMAIL ||
  undefined;

/** Help centre: short answers that open in place, and a way to reach us. */
export default function HelpScreen() {
  const { t } = useTranslation();
  const { colors, hitArea } = useTheme();
  const router = useRouter();
  const [open, setOpen] = useState<HelpArticleId | undefined>();
  const email = supportEmail();

  const contact = () =>
    void Linking.openURL(
      `mailto:${email}?subject=${encodeURIComponent(t("help.contactSubject"))}&body=${encodeURIComponent(`\n\n${diagnostics()}`)}`,
    );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        <ScreenHeader
          title={t("help.title")}
          backLabel={t("help.back")}
          onBack={() => router.back()}
          scene="mailbox"
        />
        <Text color="muted">{t("help.intro")}</Text>

        <ListGroup>
          {HELP_ARTICLES.map((id) => {
            const expanded = open === id;
            return (
              <View key={id}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t(`help.articles.${id}.title`)}
                  accessibilityState={{ expanded }}
                  onPress={() => setOpen(expanded ? undefined : id)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    minHeight: hitArea.min + 8,
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                  }}
                >
                  <Text variant="bodyStrong" style={{ flex: 1 }}>
                    {t(`help.articles.${id}.title`)}
                  </Text>
                  <Icon name={expanded ? "up" : "down"} size={18} color={colors.muted} />
                </Pressable>
                {expanded ? (
                  <Text style={{ paddingHorizontal: 16, paddingBottom: 14 }}>
                    {t(`help.articles.${id}.body`)}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </ListGroup>

        <Card style={{ gap: 8 }}>
          <Text variant="caption" color="muted">
            {t("help.contactNote")}
          </Text>
          {email ? (
            <Button label={t("help.contact")} icon="chat" fullWidth onPress={contact} />
          ) : (
            <Text accessibilityLiveRegion="polite">{t("help.contactUnavailable")}</Text>
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
