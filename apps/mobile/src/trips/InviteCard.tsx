import * as Linking from "expo-linking";
import { type ReactNode, useState } from "react";
import { Pressable, Share, View } from "react-native";

import { NetworkError } from "@voyagami/api-client";

import { track } from "@/analytics/track";
import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Button, QrCode, Sheet, Text, useLargeText, WavePattern } from "@/ui";
import { Icon } from "@/ui/icons";

/** Brings people onto a trip: what they may do, then a link to share or a QR code to scan. Owners only. */
export function InviteCard({
  tripId,
  tripTitle,
  onInvited,
  children,
}: {
  tripId: string;
  tripTitle: string;
  onInvited?: () => Promise<void>;
  /** Goes at the bottom of the card, such as the links that are out there. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const large = useLargeText();
  const { api } = useAuth();
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [qr, setQr] = useState<{ link: string; code: string } | undefined>();

  /** Makes a link. The token is shown only now, so it goes straight to the share sheet or a QR code. */
  async function invite(as: "share_sheet" | "qr") {
    setBusy(true);
    setError(undefined);
    try {
      const { token } = await api.unwrap(
        api.POST("/v1/trips/{tripId}/invites", {
          params: { path: { tripId } },
          body: { role },
        }),
      );
      const link = Linking.createURL("join", { queryParams: { token } });
      track("invite_sent", { tripId, channel: as, role });
      if (as === "qr") setQr({ link, code: token });
      else {
        await Share.share({
          message: t("crew.shareMessage", { trip: tripTitle, link, code: token }),
        });
      }
      await onInvited?.();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "crew.errors.offline" : "crew.errors.generic"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <View
        style={{
          gap: 14,
          padding: 18,
          borderRadius: radius.card + 4,
          backgroundColor: colors.indigo,
          overflow: "hidden",
        }}
      >
        <WavePattern opacity={0.09} />
        <Text variant="title" color="white" heading>
          {t("crew.inviteHeading")}
        </Text>
        <View
          accessibilityRole="radiogroup"
          style={{ flexDirection: large ? "column" : "row", gap: 8 }}
        >
          {(["editor", "viewer"] as const).map((r) => (
            <Pressable
              key={r}
              accessibilityRole="radio"
              accessibilityLabel={t(`crew.inviteAs.${r}`)}
              accessibilityHint={t(`crew.roleHint.${r}`)}
              accessibilityState={{ checked: r === role }}
              onPress={() => setRole(r)}
              style={{
                ...(large ? null : { flex: 1 }),
                gap: 2,
                padding: 12,
                borderRadius: 16,
                borderWidth: 2,
                borderColor: r === role ? colors.goldBright : "rgba(255,255,255,0.3)",
              }}
            >
              <Text variant="bodyStrong" color="white">
                {t(`crew.inviteAs.${r}`)}
              </Text>
              <Text variant="caption" color="white">
                {t(`crew.roleHint.${r}`)}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <Button
            label={t("crew.invite")}
            icon="share"
            variant="secondary"
            loading={busy}
            onPress={() => void invite("share_sheet")}
            style={{ flexGrow: 1, maxWidth: "100%" }}
          />
          <Button
            label={t("crew.qr.button")}
            variant="secondary"
            disabled={busy}
            onPress={() => void invite("qr")}
          />
        </View>
        {children}
      </View>
      {error ? (
        <Text color="vermilion" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Sheet
        visible={qr !== undefined}
        onClose={() => setQr(undefined)}
        title={t("crew.qr.title", { trip: tripTitle })}
        closeLabel={t("crew.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        {qr ? (
          <View style={{ gap: 14, paddingBottom: 12 }}>
            <QrCode value={qr.link} label={t("crew.qr.label", { trip: tripTitle })} />
            <Text style={{ textAlign: "center" }}>{t("crew.qr.hint")}</Text>
            <Text variant="caption" selectable style={{ textAlign: "center" }}>
              {t("crew.qr.code", { code: qr.code })}
            </Text>
          </View>
        ) : null}
      </Sheet>
    </>
  );
}
