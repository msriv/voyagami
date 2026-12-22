import { formatMoney } from "@voyagami/locale";
import { Pressable, TextInput, View } from "react-native";

import type { components } from "@voyagami/api-client";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Avatar, IconButton, Text, useLargeText } from "@/ui";
import { Icon } from "@/ui/icons";

import { parseAmount, shareOut } from "./money";

type Member = components["schemas"]["Member"];

export const SPLITS = ["equal", "exact", "shares"] as const;

export interface Split {
  method: (typeof SPLITS)[number];
  /** Who is in an equal split. */
  uids: string[];
  /** Typed amounts, in the trip's currency. */
  amounts: Record<string, string>;
  /** Shares each. One when not set. */
  weights: Record<string, number>;
}

/** What the API takes. Undefined when it does not add up yet. */
export function splitBody(
  split: Split,
  crew: Member[],
  total: number,
  currency: string,
): components["schemas"]["SplitInput"] | undefined {
  if (split.method === "equal") {
    return split.uids.length > 0
      ? { method: "equal", parts: split.uids.map((uid) => ({ uid })) }
      : undefined;
  }
  const parts = crew
    .map(({ uid }) => ({
      uid,
      value:
        split.method === "exact"
          ? (parseAmount(split.amounts[uid] ?? "", currency) ?? 0)
          : (split.weights[uid] ?? 1),
    }))
    .filter((p) => p.value > 0);
  if (parts.length === 0) return undefined;
  if (split.method === "exact" && parts.reduce((n, p) => n + p.value, 0) !== total) {
    return undefined;
  }
  return { method: split.method, parts };
}

/** Who shares an expense and how: evenly, by amounts, or by shares, with what each one pays. */
export function SplitCard({
  crew,
  who,
  split,
  onChange,
  total,
  currency,
  locale,
}: {
  crew: Member[];
  who: (m: Member) => string;
  split: Split;
  onChange: (next: Split) => void;
  /** The expense in the trip's currency, once it is known. */
  total: number | undefined;
  currency: string;
  locale: string;
}) {
  const { t } = useTranslation();
  const { colors, hitArea, radius, fontFamily } = useTheme();
  const large = useLargeText();
  const { method } = split;
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const weight = (uid: string) =>
    method === "equal" ? (split.uids.includes(uid) ? 1 : 0) : (split.weights[uid] ?? 1);
  const each =
    total === undefined
      ? {}
      : shareOut(
          total,
          crew.map(({ uid }) => ({ uid, weight: weight(uid) })),
        );
  const typed = crew.reduce(
    (n, { uid }) => n + (parseAmount(split.amounts[uid] ?? "", currency) ?? 0),
    0,
  );
  const left = (total ?? 0) - typed;
  const share = (uid: string) => (weight(uid) > 0 && total !== undefined ? each[uid] : undefined);

  return (
    <View style={{ borderRadius: 22, padding: 16, gap: 14, backgroundColor: colors.surface }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <Text variant="bodyStrong" style={{ flexGrow: 1 }}>
          {t("addExpense.sharedByLabel")}
        </Text>
        <View
          accessibilityRole="radiogroup"
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            flexShrink: 1,
            borderRadius: large ? 22 : radius.pill,
            backgroundColor: colors.washi,
          }}
        >
          {SPLITS.map((m) => (
            <Pressable
              key={m}
              accessibilityRole="radio"
              accessibilityLabel={t(`addExpense.split.${m}`)}
              accessibilityState={{ checked: m === method }}
              onPress={() => onChange({ ...split, method: m })}
              style={{
                minHeight: hitArea.min,
                paddingHorizontal: 13,
                justifyContent: "center",
                borderRadius: radius.pill,
                backgroundColor: m === method ? colors.night : "transparent",
              }}
            >
              <Text
                variant="caption"
                color={m === method ? "white" : "ink"}
                style={{ fontWeight: "800" }}
              >
                {t(`addExpense.split.${m}`)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {method === "equal" ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 14 }}>
          {crew.map((m) => {
            const on = split.uids.includes(m.uid);
            const pays = share(m.uid);
            return (
              <Pressable
                key={m.uid}
                accessibilityRole="button"
                accessibilityLabel={who(m)}
                accessibilityState={{ selected: on }}
                accessibilityValue={pays === undefined ? undefined : { text: money(pays) }}
                onPress={() =>
                  onChange({
                    ...split,
                    uids: on ? split.uids.filter((u) => u !== m.uid) : [...split.uids, m.uid],
                  })
                }
                style={{
                  flexBasis: large ? "44%" : "22%",
                  flexGrow: 1,
                  maxWidth: large ? "50%" : "33%",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <View style={{ opacity: on ? 1 : 0.35 }}>
                  <Avatar seed={m.avatarSeed} size={46} />
                </View>
                {on ? (
                  <View
                    style={{
                      position: "absolute",
                      top: 28,
                      left: "50%",
                      marginLeft: 10,
                      borderRadius: 9,
                      padding: 2,
                      backgroundColor: colors.success,
                    }}
                  >
                    <Icon name="check" size={13} color={colors.white} />
                  </View>
                ) : null}
                <Text
                  variant="caption"
                  color={on ? "ink" : "muted"}
                  style={{ textAlign: "center" }}
                >
                  {who(m)}
                </Text>
                {pays !== undefined ? (
                  <Text variant="caption" color="ink" style={{ fontWeight: "800" }}>
                    {money(pays)}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {crew.map((m) => {
            const n = split.weights[m.uid] ?? 1;
            const set = (value: number) =>
              onChange({ ...split, weights: { ...split.weights, [m.uid]: value } });
            const pays = share(m.uid);
            return (
              <View
                key={m.uid}
                style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}
              >
                <Avatar seed={m.avatarSeed} size={38} />
                <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 70 }}>
                  <Text variant="bodyStrong">{who(m)}</Text>
                  {method === "shares" && pays !== undefined ? (
                    <Text variant="caption">{money(pays)}</Text>
                  ) : null}
                </View>
                {method === "exact" ? (
                  <TextInput
                    accessibilityLabel={t("addExpense.split.amountFor", {
                      name: who(m),
                      currency,
                    })}
                    value={split.amounts[m.uid] ?? ""}
                    onChangeText={(text) =>
                      onChange({ ...split, amounts: { ...split.amounts, [m.uid]: text } })
                    }
                    keyboardType="decimal-pad"
                    maxLength={14}
                    placeholder={currency}
                    placeholderTextColor={colors.muted}
                    style={{
                      minHeight: hitArea.min,
                      minWidth: 120,
                      flexGrow: large ? 1 : 0,
                      paddingHorizontal: 12,
                      borderRadius: radius.button,
                      backgroundColor: colors.washi,
                      color: colors.ink,
                      fontFamily: fontFamily.bodyBold,
                      fontSize: 16,
                      textAlign: "right",
                    }}
                  />
                ) : (
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <IconButton
                      accessibilityLabel={t("addExpense.split.fewer", { name: who(m) })}
                      disabled={n === 0}
                      onPress={() => set(n - 1)}
                    >
                      <Icon name="minus" size={18} color={colors.ink} />
                    </IconButton>
                    <Text
                      variant="bodyStrong"
                      accessibilityLabel={t("addExpense.split.count", { count: n })}
                      style={{ minWidth: 24, textAlign: "center" }}
                    >
                      {String(n)}
                    </Text>
                    <IconButton
                      accessibilityLabel={t("addExpense.split.more", { name: who(m) })}
                      disabled={n === 99}
                      onPress={() => set(n + 1)}
                    >
                      <Icon name="plus" size={18} color={colors.ink} />
                    </IconButton>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
      {method === "exact" && total !== undefined ? (
        <Text
          variant="caption"
          color={left === 0 ? "success" : "ink"}
          accessibilityLiveRegion="polite"
        >
          {left === 0
            ? t("addExpense.split.adds")
            : t(left > 0 ? "addExpense.split.left" : "addExpense.split.over", {
                amount: money(Math.abs(left)),
              })}
        </Text>
      ) : null}
    </View>
  );
}
