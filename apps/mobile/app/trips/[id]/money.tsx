import { defaultCurrency, formatDate, formatMoney, minorDigits } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Share, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError, type components } from "@voyagami/api-client";

import { localFirst } from "@/local/localFirst";
import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { LiveRate, rateSides } from "@/trips/LiveRate";
import { useTripChanges } from "@/trips/useTripChanges";
import { isoToDate } from "@/trips/dates";
import { kindIcon } from "@/trips/kindIcons";
import { parseAmount } from "@/trips/money";
import { Owes } from "@/trips/Owes";
import { SpentCard } from "@/trips/SpentCard";
import type { Trip } from "@/trips/summary";
import { useRate } from "@/trips/useRate";
import {
  Button,
  Card,
  Chip,
  Fab,
  FAB_SPACE,
  IconButton,
  Input,
  ListGroup,
  ListRow,
  ScreenHeader,
  Sheet,
  Text,
  Tiles,
} from "@/ui";
import { Icon } from "@/ui/icons";

type Expense = components["schemas"]["Expense"];
type Budget = components["schemas"]["BudgetSummary"];

type State =
  | { kind: "loading" }
  | {
      kind: "ready";
      trip: Trip;
      expenses: Expense[];
      budget: Budget;
      me: string;
      names: Record<string, string>;
      // Missing from a copy kept by an older app.
      crew?: components["schemas"]["Member"][];
      balances?: components["schemas"]["Balances"] | undefined;
    }
  | { kind: "notFound" }
  | { kind: "error" };

/** Spending on a trip, newest day first. Adding comes from its own screen. */
export default function MoneyScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { currency: home } = useProfile();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [open, setOpen] = useState<Expense | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [setting, setSetting] = useState(false);
  const [target, setTarget] = useState("");
  const [scope, setScope] = useState<"perPerson" | "group">("group");

  const homeRate = useRate(
    state.kind === "ready" ? state.trip.settlementCurrency : undefined,
    home,
  );

  const load = useCallback(async () => {
    try {
      await localFirst(
        `expenses:${id}`,
        async () => {
          const [trip, { expenses }, budget, me, { members }, balances] = await Promise.all([
            api.unwrap(api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } })),
            api.unwrap(
              api.GET("/v1/trips/{tripId}/expenses", { params: { path: { tripId: id } } }),
            ),
            api.unwrap(api.GET("/v1/trips/{tripId}/budget", { params: { path: { tripId: id } } })),
            api.unwrap(api.GET("/v1/me")),
            api.unwrap(api.GET("/v1/trips/{tripId}/members", { params: { path: { tripId: id } } })),
            // Settle up has its own page and says there what went wrong.
            api
              .unwrap(api.GET("/v1/trips/{tripId}/balances", { params: { path: { tripId: id } } }))
              .catch(() => undefined),
          ]);
          const names = Object.fromEntries(members.map((m) => [m.uid, m.displayName ?? ""]));
          return { trip, expenses, budget, me: me.id, names, crew: members, balances };
        },
        (d) => setState({ kind: "ready", ...d }),
      );
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "not_found" ? { kind: "notFound" } : { kind: "error" },
      );
    }
  }, [api, id]);

  // Also reloads on coming back from adding an expense.
  useTripChanges(id, () => void load());

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const back = (
    <IconButton
      accessibilityLabel={t("money.back")}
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
            <Text>{state.kind === "notFound" ? t("money.notFound") : t("money.loadError")}</Text>
            {state.kind === "error" ? (
              <Button label={t("money.retry")} variant="secondary" onPress={() => void load()} />
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const ready = state;
  const { trip, expenses, budget, me, names, crew, balances } = state;
  const currency = trip.settlementCurrency;
  const canEdit = trip.role !== "viewer";
  // Everything this trip touches: where it goes, what was paid in, and the person's own currency.
  const others = [
    ...new Set([
      ...trip.destinations.flatMap((d) => defaultCurrency(d.countryCode) ?? []),
      ...expenses.map((x) => x.original.currency),
      ...(home ? [home] : []),
    ]),
  ].filter((c) => c !== currency);
  const days = [...new Set(expenses.map((x) => x.date))];
  const day = (iso: string) => formatDate(isoToDate(iso), locale, { timeZone: "UTC" });

  async function remove(expense: Expense) {
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.DELETE("/v1/trips/{tripId}/expenses/{expenseId}", {
          params: { path: { tripId: id, expenseId: expense.id } },
        }),
      );
      setState({ ...ready, expenses: expenses.filter((x) => x.id !== expense.id) });
      setOpen(undefined);
      await load(); // the totals and who owes whom
    } catch (e) {
      setError(t(e instanceof NetworkError ? "money.errors.offline" : "money.errors.generic"));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Hands the CSV to the phone's share sheet as text.
   * shortcut: shared as text, not a .csv file, until a file-sharing module is added.
   */
  async function exportCsv() {
    setBusy(true);
    setError(undefined);
    try {
      const { data, response } = await api.GET("/v1/trips/{tripId}/expenses/export", {
        params: { path: { tripId: id } },
        parseAs: "text",
      });
      if (!response.ok || typeof data !== "string") throw new ApiError(response.status, undefined);
      await Share.share({ title: t("money.export.title", { name: trip.title }), message: data });
    } catch (e) {
      setError(t(e instanceof NetworkError ? "money.errors.offline" : "money.errors.generic"));
    } finally {
      setBusy(false);
    }
  }

  async function saveBudget() {
    const minor = parseAmount(target, currency);
    if (minor === undefined) {
      return setError(t("money.budget.errors.amount", { digits: minorDigits(currency) }));
    }
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.PATCH("/v1/trips/{tripId}", {
          params: { path: { tripId: id } },
          body: { budget: { scope, amount: { amountMinor: minor, currency } } },
        }),
      );
      setSetting(false);
      await load();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "money.errors.offline" : "money.errors.generic"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: FAB_SPACE, gap: 16 }}>
        <ScreenHeader
          title={t("money.title")}
          subtitle={trip.title}
          backLabel={t("money.back")}
          onBack={() => router.back()}
          scene="coins"
        />

        <SpentCard
          budget={budget}
          people={crew?.filter((m) => m.status === "active").length ?? 0}
          locale={locale}
          homeRate={homeRate}
        />

        {balances && crew ? (
          <Owes
            tripId={id}
            title={trip.title}
            balances={balances}
            crew={crew}
            me={me}
            locale={locale}
          />
        ) : null}

        <Tiles
          columns={3}
          tiles={[
            {
              key: "settle",
              label: t("settle.open"),
              icon: "check",
              onPress: () => router.push(`/trips/${id}/settle`),
            },
            ...(trip.role === "owner"
              ? [
                  {
                    key: "budget",
                    label: t(
                      budget.targetMinor === undefined ? "money.budget.set" : "money.budget.change",
                    ),
                    icon: "wallet" as const,
                    onPress: () => {
                      setError(undefined);
                      setSetting(true);
                    },
                  },
                ]
              : []),
            ...(expenses.length > 0
              ? [
                  {
                    key: "export",
                    label: t("money.export.button"),
                    icon: "share" as const,
                    busy,
                    onPress: () => void exportCsv(),
                  },
                ]
              : []),
          ]}
        />
        {error && !open && !setting ? (
          <Text color="vermilion" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}

        {others.length > 0 ? (
          <Card>
            <Text variant="bodyStrong">{t("rates.title")}</Text>
            {others.map((c) => (
              <LiveRate key={c} from={currency} to={c} />
            ))}
            <Text variant="caption">{t("rates.keeps")}</Text>
          </Card>
        ) : null}

        {expenses.length === 0 ? (
          <Text color="muted">{t(canEdit ? "money.empty" : "money.emptyViewer")}</Text>
        ) : null}
        {days.map((iso) => (
          <View key={iso} style={{ gap: 8 }}>
            <Text variant="bodyStrong">{day(iso)}</Text>
            <ListGroup>
              {expenses
                .filter((x) => x.date === iso)
                .map((x) => {
                  const amount = formatMoney(x.settlement.amountMinor, currency, locale);
                  return (
                    <ListRow
                      key={x.id}
                      label={x.description}
                      detail={[
                        x.paidByUid === me
                          ? t("money.paidByYou")
                          : t("money.paidByName", {
                              name: names[x.paidByUid] || t("members.former"),
                            }),
                        x.split.shares.length > 1
                          ? t("money.splitWays", { count: x.split.shares.length })
                          : "",
                        x.original.currency === currency
                          ? ""
                          : formatMoney(x.original.amountMinor, x.original.currency, locale),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      accessibilityLabel={t("money.expenseLabel", {
                        name: x.description,
                        amount,
                        date: day(x.date),
                      })}
                      icon={kindIcon(x.category)}
                      end={<Text variant="bodyStrong">{amount}</Text>}
                      {...(canEdit
                        ? {
                            onPress: () => {
                              setError(undefined);
                              setOpen(x);
                            },
                          }
                        : null)}
                    />
                  );
                })}
            </ListGroup>
          </View>
        ))}
      </ScrollView>
      {canEdit ? (
        <Fab label={t("money.add")} onPress={() => router.push(`/trips/${id}/add-expense`)} />
      ) : null}

      <Sheet
        visible={open !== undefined}
        onClose={() => setOpen(undefined)}
        title={open?.description ?? t("money.deleteTitle")}
        closeLabel={t("money.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <View style={{ gap: 12, paddingBottom: 12 }}>
          {open ? <Text>{formatMoney(open.settlement.amountMinor, currency, locale)}</Text> : null}
          {open?.rate ? (
            <Text variant="caption">
              {t("money.paidIn", {
                amount: formatMoney(open.original.amountMinor, open.original.currency, locale),
                ...rateSides(open.rate, open.original.currency, currency, locale),
              })}
            </Text>
          ) : null}
          <ListGroup>
            <ListRow
              label={t("money.remove")}
              icon="trash"
              tint={colors.gold}
              loading={busy}
              onPress={() => open && void remove(open)}
            />
          </ListGroup>
          {error ? (
            <Text color="vermilion" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </View>
      </Sheet>

      <Sheet
        visible={setting}
        onClose={() => setSetting(false)}
        title={t("money.budget.title")}
        closeLabel={t("money.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <View style={{ gap: 12, paddingBottom: 12 }}>
          <Input
            label={t("money.budget.amountLabel", { currency })}
            value={target}
            onChangeText={setTarget}
            keyboardType="decimal-pad"
            maxLength={14}
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {(["group", "perPerson"] as const).map((k) => (
              <Chip
                key={k}
                label={t(`money.budget.scopes.${k}`)}
                selected={k === scope}
                onPress={() => setScope(k)}
              />
            ))}
          </View>
          <Button
            label={t("money.budget.save")}
            fullWidth
            loading={busy}
            onPress={() => void saveBudget()}
          />
          {error ? (
            <Text color="vermilion" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </View>
      </Sheet>
    </SafeAreaView>
  );
}
