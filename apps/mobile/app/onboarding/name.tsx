import { useRouter } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { NetworkError } from "@voyagami/api-client";

import { useAuth, withDetail } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { Avatar, Button, IconButton, Input, Text } from "@/ui";
import { Icon } from "@/ui/icons";

/**
 * Asks for a name when the profile has none, and changes it later from Profile. Phone sign-in
 * brings no name. A sign-in that does bring one, such as Google, never lands here by itself.
 */
export default function NameScreen() {
  const { t } = useTranslation();
  const { colors, hitArea } = useTheme();
  const router = useRouter();
  const { api, onboarded } = useAuth();
  const { displayName, avatarSeed, reload, putOffName } = useProfile();
  const [typed, setTyped] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const name = (typed ?? displayName ?? "").trim();
  const opened = router.canGoBack();

  function leave() {
    if (opened) router.back();
    else router.replace(onboarded ? "/" : "/onboarding/style");
  }

  async function save() {
    if (!name) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(api.PATCH("/v1/me", { body: { displayName: name } }));
      // If the re-read fails the old profile stays, so do not ask again for what was just saved.
      putOffName();
      await reload();
      leave();
    } catch (e) {
      setError(
        withDetail(
          t(e instanceof NetworkError ? "signIn.errors.offline" : "signIn.errors.generic"),
          e,
          true,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 24, gap: 20, flexGrow: 1 }}
        >
          {opened ? (
            <View style={{ flexDirection: "row" }}>
              <IconButton
                accessibilityLabel={t("onboarding.name.back")}
                variant="secondary"
                onPress={leave}
              >
                <Icon name="back" color={colors.ink} />
              </IconButton>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("onboarding.name.later")}
              disabled={busy}
              onPress={() => {
                putOffName();
                leave();
              }}
              style={{ alignSelf: "flex-end", minHeight: hitArea.min, justifyContent: "center" }}
            >
              <Text variant="bodyStrong">{t("onboarding.name.later")}</Text>
            </Pressable>
          )}
          <Avatar seed={avatarSeed} size={120} />
          <View style={{ gap: 8 }}>
            <Text variant="display" heading>
              {t("onboarding.name.title")}
            </Text>
            <Text color="muted">{t("onboarding.name.intro")}</Text>
          </View>
          <Input
            label={t("onboarding.name.label")}
            error={error}
            value={typed ?? displayName ?? ""}
            onChangeText={setTyped}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            maxLength={80}
            returnKeyType="done"
            onSubmitEditing={() => void save()}
          />
          <Button
            label={t("onboarding.name.save")}
            onPress={() => void save()}
            loading={busy}
            disabled={!name}
            fullWidth
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
