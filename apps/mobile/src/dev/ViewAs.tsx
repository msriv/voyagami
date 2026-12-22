import { useEffect, useState } from "react";

import { signInErrorKey, useAuth, withDetail } from "@/auth";
import { loadOwnSession, loadTokens, saveOwnSession, type OwnSession } from "@/auth/tokenStore";
import { useTranslation } from "@/i18n";
import { flushQueue } from "@/local/offlineHook";
import { failedWrites, pendingWrites } from "@/local/queue";
import { useTheme } from "@/theme";
import { ListGroup, ListRow, Sheet, Text } from "@/ui";
import { Icon, type IconName } from "@/ui/icons";

type Person = {
  key: "viewer" | "editor" | "free" | "plus" | "pass";
  phone: string;
  icon: IconName;
};

/** The test accounts the dev server keeps, as in services/api/cmd/api/devplans.go. */
export const PEOPLE: Person[] = [
  { key: "viewer", phone: "+15555550105", icon: "search" },
  { key: "editor", phone: "+15555550104", icon: "pencil" },
  { key: "free", phone: "+15555550101", icon: "person" },
  { key: "plus", phone: "+15555550102", icon: "crown" },
  { key: "pass", phone: "+15555550103", icon: "ticket" },
];

/** The dev server's fixed code. A server outside dev has no fixed code, so none of this works there. */
const DEV_CODE = "123456";

/**
 * Test builds only: look at the app as a crew viewer or editor, or as someone on Free, Plus or a
 * Trip Pass. It really signs in as that person, so the server decides what they may do, and keeps
 * the tester's own session on the phone for the way back. See docs/testing.md.
 */
export function ViewAs() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api, switchSession } = useAuth();
  const [own, setOwn] = useState<OwnSession | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    void loadOwnSession()
      .then(setOwn)
      .catch(() => undefined);
  }, []);

  const now = PEOPLE.find((p) => p.phone === own?.viewingAs);

  async function become(person: Person) {
    if (!own) {
      // Switching clears what the phone holds, so the tester's own changes must be sent first.
      await flushQueue(api);
      if ((await pendingWrites()).length + (await failedWrites()).length > 0) {
        setError(t("viewAs.unsent"));
        return;
      }
    }
    // Renews an old session now, so nothing renews it halfway through the switch.
    await api.unwrap(api.GET("/v1/me"));
    const { accessToken, refreshToken } = await api.unwrap(
      api.POST("/v1/auth/otp/verify", { body: { phone: person.phone, code: DEV_CODE } }),
    );
    const tokens = own?.tokens ?? (await loadTokens());
    if (!tokens) return;
    await saveOwnSession({ tokens, viewingAs: person.phone });
    switchSession({ accessToken, refreshToken });
  }

  async function goBack(tokens: OwnSession["tokens"]) {
    await saveOwnSession(null);
    switchSession(tokens);
  }

  const pick = (key: string, go: () => Promise<void>) => {
    setBusy(key);
    setError(undefined);
    go()
      .catch((e: unknown) => setError(withDetail(t(`signIn.errors.${signInErrorKey(e)}`), e)))
      .finally(() => setBusy(undefined));
  };

  return (
    <>
      <ListGroup title={t("viewAs.section")}>
        <ListRow
          label={t("viewAs.title")}
          detail={t(`viewAs.people.${now?.key ?? "you"}.name`)}
          icon="people"
          onPress={() => setOpen(true)}
        />
      </ListGroup>
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={t("viewAs.title")}
        closeLabel={t("viewAs.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <ListGroup>
          <ListRow
            label={t("viewAs.people.you.name")}
            detail={t("viewAs.people.you.note")}
            icon="home"
            selected={!own}
            loading={busy === "you"}
            disabled={busy !== undefined}
            onPress={() => (own ? pick("you", () => goBack(own.tokens)) : setOpen(false))}
          />
          {PEOPLE.map((p) => (
            <ListRow
              key={p.key}
              label={t(`viewAs.people.${p.key}.name`)}
              detail={t(`viewAs.people.${p.key}.note`)}
              icon={p.icon}
              tint={colors.gold}
              selected={p === now}
              loading={busy === p.key}
              disabled={busy !== undefined}
              onPress={() => (p === now ? setOpen(false) : pick(p.key, () => become(p)))}
            />
          ))}
        </ListGroup>
        {error ? (
          <Text accessibilityRole="alert" color="vermilion">
            {error}
          </Text>
        ) : null}
        <Text variant="caption">{t("viewAs.note")}</Text>
      </Sheet>
    </>
  );
}
