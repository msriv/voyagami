import { formatMoney } from "@voyagami/locale";
import { useRouter } from "expo-router";
import { Pressable, Share, View } from "react-native";

import type { components } from "@voyagami/api-client";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Avatar, Text, useLargeText } from "@/ui";

type Member = components["schemas"]["Member"];

/** What the viewer owes and is owed, on the Money page. Pressing it opens Settle up. */
export function Owes({
  tripId,
  title,
  balances,
  crew,
  me,
  locale,
}: {
  tripId: string;
  /** The trip's name, for the reminder. */
  title: string;
  balances: components["schemas"]["Balances"];
  crew: Member[];
  me: string;
  locale: string;
}) {
  const { t } = useTranslation();
  const { colors, hitArea, radius } = useTheme();
  const large = useLargeText();
  const router = useRouter();
  const money = (minor: number) => formatMoney(minor, balances.currency, locale);
  const mine = balances.transfers.filter((x) => x.fromUid === me || x.toUid === me);
  if (mine.length === 0) return null;
  const net = mine.reduce((n, x) => n + (x.toUid === me ? x.amountMinor : -x.amountMinor), 0);
  const member = (uid: string) => crew.find((m) => m.uid === uid);
  const name = (uid: string) => member(uid)?.displayName || t("members.former");
  const debts = mine.filter((x) => x.toUid === me);

  /** The person picks who gets it and sends it, from the phone's share sheet. */
  const remind = () =>
    void Share.share({
      message: [
        t("money.owes.reminder", { trip: title }),
        ...debts.map((x) =>
          t("money.owes.reminderLine", { name: name(x.fromUid), amount: money(x.amountMinor) }),
        ),
      ].join("\n"),
    }).catch(() => undefined);

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: 8 }}>
        <Text variant="title" heading style={{ flexGrow: 1 }}>
          {t("settle.open")}
        </Text>
        <Text variant="caption" color={net >= 0 ? "success" : "ink"} style={{ fontWeight: "800" }}>
          {t(net >= 0 ? "money.owes.owed" : "money.owes.owe", { amount: money(Math.abs(net)) })}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={t("settle.open")}
        onPress={() => router.push(`/trips/${tripId}/settle`)}
        style={{
          borderRadius: radius.card,
          paddingHorizontal: 16,
          paddingVertical: 6,
          backgroundColor: colors.white,
        }}
      >
        {mine.map((x, i) => {
          const other = x.toUid === me ? x.fromUid : x.toUid;
          return (
            <View
              key={other}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                minHeight: 58,
                paddingVertical: 8,
                borderTopWidth: i > 0 ? 1 : 0,
                borderTopColor: colors.line,
              }}
            >
              <Avatar seed={member(other)?.avatarSeed} size={38} />
              <View
                style={{
                  flex: 1,
                  flexDirection: large ? "column" : "row",
                  alignItems: large ? "flex-start" : "center",
                  gap: large ? 0 : 10,
                }}
              >
                <Text variant="bodyStrong" style={large ? undefined : { flex: 1 }}>
                  {t(x.toUid === me ? "money.owes.themYou" : "money.owes.youThem", {
                    name: name(other),
                  })}
                </Text>
                <Text variant="bodyStrong">{money(x.amountMinor)}</Text>
              </View>
            </View>
          );
        })}
      </Pressable>
      {debts.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={remind}
          style={{ minHeight: hitArea.min, justifyContent: "center", alignSelf: "flex-end" }}
        >
          <Text variant="caption" color="indigo" style={{ fontWeight: "800" }}>
            {t("money.owes.remind")}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
