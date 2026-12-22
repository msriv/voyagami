import { formatMoney } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { RateEstimate, RateLine } from "@/trips/LiveRate";
import { useRate } from "@/trips/useRate";
import { Avatar, Button, Card, IconButton, ScreenHeader, Text, useLargeText } from "@/ui";
import { Icon } from "@/ui/icons";
import { track } from "@/analytics/track";

type Balances = components["schemas"]["Balances"];
type Settlement = components["schemas"]["Settlement"];

type State =
  | { kind: "loading" }
  | {
      kind: "ready";
      balances: Balances;
      settlements: Settlement[];
      names: Record<string, string>;
      avatars: Record<string, string>;
      me: string;
    }
  | { kind: "notFound" }
  | { kind: "error" };

/** Who owes whom, with the short list of payments that clears everyone. Voyagami never moves money. */
export default function SettleScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const large = useLargeText();
  const { api } = useAuth();
  const router = useRouter();
  const { currency: home } = useProfile();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState<string | undefined>();

  const homeRate = useRate(state.kind === "ready" ? state.balances.currency : undefined, home);

  const load = useCallback(async () => {
    try {
      const path = { params: { path: { tripId: id } } };
      const [balances, { settlements }, { members }, me] = await Promise.all([
        api.unwrap(api.GET("/v1/trips/{tripId}/balances", path)),
        api.unwrap(api.GET("/v1/trips/{tripId}/settlements", path)),
        api.unwrap(api.GET("/v1/trips/{tripId}/members", path)),
        api.unwrap(api.GET("/v1/me")),
      ]);
      const names = Object.fromEntries(members.map((m) => [m.uid, m.displayName ?? ""]));
      const avatars = Object.fromEntries(members.map((m) => [m.uid, m.avatarSeed]));
      setState({ kind: "ready", balances, settlements, names, avatars, me: me.id });
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "not_found" ? { kind: "notFound" } : { kind: "error" },
      );
    }
  }, [api, id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const back = (
    <IconButton
      accessibilityLabel={t("settle.back")}
      variant="secondary"
      onPress={() => router.back()}
    >
      <Icon name="back" color={colors.ink} />
    </IconButton>
  );

  if (state.kind !== "ready") {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi, padding: 20, gap: 16 }}>
        <View style={{ flexDirection: "row" }}>{back}</View>
        {state.kind === "loading" ? null : (
          <View style={{ gap: 12 }}>
            <Text>{state.kind === "notFound" ? t("settle.notFound") : t("settle.loadError")}</Text>
            {state.kind === "error" ? (
              <Button label={t("settle.retry")} variant="secondary" onPress={() => void load()} />
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const { balances, settlements, names, avatars, me } = state;
  const { currency } = balances;
  const money = (n: number) => formatMoney(n, currency, locale);
  const who = (uid: string) => (uid === me ? t("settle.you") : names[uid] || t("members.former"));

  async function markPaid(fromUid: string, toUid: string, amountMinor: number) {
    const key = `${fromUid}>${toUid}`;
    setBusy(key);
    setError(undefined);
    try {
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/settlements", {
          params: { path: { tripId: id } },
          body: { fromUid, toUid, amountMinor, method: "manual" },
        }),
      );
      track("settle_up_recorded", { tripId: id, method: "other" });
      await load();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "settle.errors.offline" : "settle.errors.generic"));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <ScreenHeader
          title={t("settle.title")}
          backLabel={t("settle.back")}
          onBack={() => router.back()}
          scene="coins"
        />

        {balances.transfers.length === 0 ? (
          <Card>
            <Text variant="bodyStrong">{t("settle.allSquare")}</Text>
          </Card>
        ) : (
          <View style={{ gap: 12 }}>
            <Text variant="bodyStrong">{t("settle.toPay")}</Text>
            <Card style={{ gap: 0, paddingVertical: 6 }}>
              {balances.transfers.map((x, i) => {
                const key = `${x.fromUid}>${x.toUid}`;
                const mine = x.fromUid === me || x.toUid === me;
                return (
                  <View
                    key={key}
                    style={{
                      flexDirection: "row",
                      flexWrap: "wrap",
                      alignItems: "center",
                      gap: 12,
                      paddingVertical: 12,
                      borderTopWidth: i > 0 ? 1 : 0,
                      borderTopColor: colors.line,
                    }}
                  >
                    <View style={{ flexDirection: "row" }}>
                      <Avatar seed={avatars[x.fromUid]} size={32} />
                      <View style={{ marginLeft: -10 }}>
                        <Avatar seed={avatars[x.toUid]} size={32} ring={colors.white} />
                      </View>
                    </View>
                    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 96 }}>
                      <Text variant="caption">
                        {t("settle.pays", { from: who(x.fromUid), to: who(x.toUid) })}
                      </Text>
                      <Text variant="title">{money(x.amountMinor)}</Text>
                      <RateEstimate minor={x.amountMinor} quote={homeRate} />
                    </View>
                    {mine ? (
                      <Button
                        label={t("settle.markPaid")}
                        accessibilityLabel={t("settle.markPaidLabel", {
                          transfer: t("settle.transfer", {
                            from: who(x.fromUid),
                            to: who(x.toUid),
                            amount: money(x.amountMinor),
                          }),
                        })}
                        variant="secondary"
                        style={{ paddingHorizontal: 14 }}
                        loading={busy === key}
                        onPress={() => void markPaid(x.fromUid, x.toUid, x.amountMinor)}
                      />
                    ) : null}
                  </View>
                );
              })}
            </Card>
            {homeRate ? (
              <View style={{ gap: 4 }}>
                <RateLine quote={homeRate} to={home} />
                <Text variant="caption">{t("rates.keepsSettle")}</Text>
              </View>
            ) : null}
          </View>
        )}
        {error ? (
          <Text color="vermilion" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}

        <Card style={{ gap: 10 }}>
          <Text variant="bodyStrong">{t("settle.balances")}</Text>
          {balances.balances.map((b) => (
            <View
              key={b.uid}
              accessible
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <Avatar seed={avatars[b.uid]} size={32} />
              <View
                style={{
                  flex: 1,
                  flexDirection: large ? "column" : "row",
                  justifyContent: "space-between",
                }}
              >
                <Text>{who(b.uid)}</Text>
                <Text color={b.amountMinor < 0 ? "vermilion" : "muted"}>
                  {b.amountMinor === 0
                    ? t("settle.even")
                    : t(b.amountMinor > 0 ? "settle.getsBack" : "settle.owes", {
                        amount: money(Math.abs(b.amountMinor)),
                      })}
                </Text>
              </View>
            </View>
          ))}
        </Card>

        {settlements.length > 0 ? (
          <Card>
            <Text variant="bodyStrong">{t("settle.history")}</Text>
            {settlements.map((s) => (
              <Text key={s.id} color="muted">
                {t("settle.paid", {
                  from: who(s.fromUid),
                  to: who(s.toUid),
                  amount: formatMoney(s.amount.amountMinor, s.amount.currency, locale),
                })}
              </Text>
            ))}
          </Card>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
