import { useRouter } from "expo-router";
import { getLocales } from "expo-localization";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError } from "@voyagami/api-client";
import { formatDate } from "@voyagami/locale";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { type IconName } from "@/ui/icons";
import { CONSENTS, useConsent } from "@/privacy/Consent";
import { exportMyData } from "@/privacy/exportData";
import { useTheme } from "@/theme";
import { Button, Card, ListGroup, ListRow, ScreenHeader, Text } from "@/ui";

/** Data and privacy: what Voyagami may use, each with its own switch you can change any time. */
const CONSENT_ICONS: Record<(typeof CONSENTS)[number], IconName> = {
  location: "pin",
  notifications: "bell",
  photos: "camera",
  analytics: "poll",
};

export default function PrivacyScreen() {
  const { t } = useTranslation();
  const { colors, hitArea } = useTheme();
  const router = useRouter();
  const { choices, set } = useConsent();
  const { api } = useAuth();
  const [deleteOn, setDeleteOn] = useState<string | undefined>();
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState<string | undefined>();
  const [blocked, setBlocked] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    void api
      .unwrap(api.GET("/v1/me/deletion"))
      .then((d) => setDeleteOn(d.scheduled ? d.deleteOn : undefined))
      .catch(() => undefined);
    void api
      .unwrap(api.GET("/v1/me/blocks"))
      .then((b) => setBlocked(b.people))
      .catch(() => undefined);
  }, [api]);

  const unblock = async (userId: string) => {
    try {
      await api.unwrap(api.DELETE("/v1/me/blocks/{userId}", { params: { path: { userId } } }));
      setBlocked((b) => b.filter((p) => p.id !== userId));
    } catch {
      setNote(t("privacy.deleteError"));
    }
  };

  const exportData = useCallback(async () => {
    setNote(t("privacy.exporting"));
    try {
      setNote((await exportMyData(api)) ? undefined : t("privacy.exportUnavailable"));
    } catch {
      setNote(t("privacy.exportError"));
    }
  }, [api, t]);

  const schedule = async () => {
    try {
      const d = await api.unwrap(api.DELETE("/v1/me"));
      setDeleteOn(d.deleteOn);
      setNote(undefined);
    } catch (e) {
      setNote(
        t(
          e instanceof ApiError && e.code === "subscription_active"
            ? "privacy.deleteSubscription"
            : "privacy.deleteError",
        ),
      );
    }
    setConfirming(false);
  };

  const keep = async () => {
    try {
      await api.unwrap(api.DELETE("/v1/me/deletion"));
      setDeleteOn(undefined);
    } catch {
      setNote(t("privacy.deleteError"));
    }
  };

  const day = deleteOn
    ? formatDate(new Date(deleteOn), getLocales()[0]?.languageTag ?? "en", { withYear: true })
    : "";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <ScreenHeader
          title={t("privacy.title")}
          backLabel={t("privacy.back")}
          onBack={() => router.back()}
          scene="vault"
        />
        <Text color="muted">{t("privacy.intro")}</Text>
        <ListGroup>
          {CONSENTS.map((kind) => (
            <ListRow
              key={kind}
              label={t(`privacy.items.${kind}.title`)}
              detail={t(`privacy.items.${kind}.body`)}
              icon={CONSENT_ICONS[kind]}
              end={
                <Switch
                  accessibilityRole="switch"
                  accessibilityLabel={t(`privacy.items.${kind}.title`)}
                  accessibilityState={{ checked: choices[kind] }}
                  value={choices[kind]}
                  onValueChange={(on) => set(kind, on)}
                  trackColor={{ true: colors.indigo, false: colors.chipOff }}
                  thumbColor={colors.white}
                  style={{ minHeight: hitArea.min }}
                />
              }
            />
          ))}
        </ListGroup>

        {blocked.length > 0 ? (
          <View style={{ gap: 8 }}>
            <ListGroup title={t("privacy.blockedTitle")}>
              {blocked.map((p) => (
                <ListRow
                  key={p.id}
                  label={t("privacy.unblock", { name: p.name || t("feed.someone") })}
                  icon="block"
                  tint={colors.gold}
                  onPress={() => void unblock(p.id)}
                />
              ))}
            </ListGroup>
            <Text variant="caption" style={{ paddingHorizontal: 4 }}>
              {t("privacy.blockedBody")}
            </Text>
          </View>
        ) : null}

        <ListGroup title={t("privacy.exportTitle")}>
          <ListRow
            label={t("privacy.exportButton")}
            accessibilityLabel={t("privacy.exportButton")}
            detail={t("privacy.exportBody")}
            icon="download"
            onPress={() => void exportData()}
          />
        </ListGroup>

        <Card style={{ gap: 8 }}>
          <Text variant="bodyStrong" heading>
            {t("privacy.deleteTitle")}
          </Text>
          {deleteOn ? (
            <>
              <Text accessibilityLiveRegion="polite">
                {t("privacy.deleteScheduled", { date: day })}
              </Text>
              <Button label={t("privacy.deleteKeep")} onPress={() => void keep()} />
            </>
          ) : confirming ? (
            <>
              <Text accessibilityLiveRegion="polite">{t("privacy.deleteConfirm")}</Text>
              <Button label={t("privacy.deleteYes")} onPress={() => void schedule()} />
              <Button
                label={t("privacy.deleteNo")}
                variant="ghost"
                onPress={() => setConfirming(false)}
              />
            </>
          ) : (
            <>
              <Text variant="caption">{t("privacy.deleteBody")}</Text>
              <Button
                label={t("privacy.deleteButton")}
                icon="trash"
                variant="ghost"
                onPress={() => setConfirming(true)}
              />
            </>
          )}
        </Card>
        {note ? <Text accessibilityLiveRegion="polite">{note}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
