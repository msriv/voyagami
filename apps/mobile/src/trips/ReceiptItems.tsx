import { formatMoney } from "@voyagami/locale";
import { Pressable, View } from "react-native";

import type { components } from "@voyagami/api-client";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Avatar, Button, Text, useLargeText } from "@/ui";

import { shareOut } from "./money";

type Schemas = components["schemas"];

/** A line of a receipt, in the receipt's currency, and who shares it. */
export type ReceiptLine = Schemas["ReceiptItem"] & { currency: string; uids: string[] };

/**
 * What each person pays of the total, by what they had. Everything that is not a line (tax, service,
 * tips, discounts) goes on top in proportion, so it always adds up to the total.
 */
export function shareItems(lines: ReceiptLine[], total: number): Record<string, number> {
  const had: Record<string, number> = {};
  for (const { amountMinor, uids } of lines) {
    const each = shareOut(
      amountMinor,
      uids.map((uid) => ({ uid, weight: 1 })),
    );
    for (const [uid, n] of Object.entries(each)) had[uid] = (had[uid] ?? 0) + n;
  }
  return shareOut(
    total,
    Object.entries(had).map(([uid, weight]) => ({ uid, weight })),
  );
}

export function itemsBody(lines: ReceiptLine[], total: number): Schemas["SplitInput"] {
  return {
    method: "exact",
    parts: Object.entries(shareItems(lines, total))
      .filter(([, value]) => value > 0)
      .map(([uid, value]) => ({ uid, value })),
  };
}

/** The lines of a scanned receipt, with the crew's faces to say who had what. */
export function ReceiptItems({
  lines,
  onChange,
  crew,
  who,
  total,
  currency,
  locale,
}: {
  lines: ReceiptLine[];
  /** Undefined goes back to splitting the whole amount. */
  onChange: (next: ReceiptLine[] | undefined) => void;
  crew: Schemas["Member"][];
  who: (m: Schemas["Member"]) => string;
  /** The expense in the trip's currency, once it is known. */
  total: number | undefined;
  currency: string;
  locale: string;
}) {
  const { t } = useTranslation();
  const { colors, hitArea } = useTheme();
  const large = useLargeText();
  const pays = total === undefined ? {} : shareItems(lines, total);

  const toggle = (i: number, uid: string) =>
    onChange(
      lines.map((line, j) => {
        if (j !== i) return line;
        const uids = line.uids.includes(uid)
          ? line.uids.filter((u) => u !== uid)
          : [...line.uids, uid];
        // Somebody had it.
        return uids.length > 0 ? { ...line, uids } : line;
      }),
    );

  return (
    <View style={{ borderRadius: 22, padding: 16, gap: 14, backgroundColor: colors.surface }}>
      <View style={{ gap: 2 }}>
        <Text variant="bodyStrong" heading>
          {t("addExpense.scan.items")}
        </Text>
        <Text variant="caption">{t("addExpense.scan.itemsHint")}</Text>
      </View>
      {lines.map((line, i) => (
        <View key={i} style={{ gap: 4 }}>
          <View
            style={{
              flexDirection: large ? "column" : "row",
              justifyContent: "space-between",
              gap: large ? 0 : 12,
            }}
          >
            <Text style={{ flexShrink: 1 }}>{line.name}</Text>
            <Text variant="bodyStrong">{formatMoney(line.amountMinor, line.currency, locale)}</Text>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
            {crew.map((m) => {
              const on = line.uids.includes(m.uid);
              return (
                <Pressable
                  key={m.uid}
                  accessibilityRole="button"
                  accessibilityLabel={t("addExpense.scan.had", { name: who(m), item: line.name })}
                  accessibilityState={{ selected: on }}
                  onPress={() => toggle(i, m.uid)}
                  style={{
                    minWidth: hitArea.min,
                    minHeight: hitArea.min,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: on ? 1 : 0.3,
                  }}
                >
                  <Avatar seed={m.avatarSeed} size={36} />
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <View style={{ height: 1, backgroundColor: colors.line }} />
      {crew.map((m) => (
        <View
          key={m.uid}
          accessible
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <Text style={{ flexShrink: 1 }}>{who(m)}</Text>
          <Text variant="bodyStrong">{formatMoney(pays[m.uid] ?? 0, currency, locale)}</Text>
        </View>
      ))}
      <Text variant="caption">{t("addExpense.scan.extras")}</Text>
      <Button
        label={t("addExpense.scan.another")}
        variant="ghost"
        style={{ alignSelf: "center" }}
        onPress={() => onChange(undefined)}
      />
    </View>
  );
}
