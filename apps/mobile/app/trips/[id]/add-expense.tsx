import { defaultCurrency, formatMoney, minorDigits } from "@voyagami/locale";
import { track } from "@/analytics/track";
import { getLocales } from "expo-localization";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { pickPhotos, RECEIPT_LONGEST } from "@/feed/photos";
import { newId, queueExpense } from "@/local/offlineHook";
import { useTranslation } from "@/i18n";
import { usePlanGate } from "@/plans/usePlanGate";
import { useConsent } from "@/privacy/Consent";
import { useTheme } from "@/theme";
import { daysInRange } from "@/trips/dates";
import { rateAge, rateSides } from "@/trips/LiveRate";
import {
  convertMinor,
  flipRate,
  minorToText,
  parseAmount,
  rateFromMajor,
  rateToMajor,
  readsBackwards,
  todayIn,
  type RateRatio,
} from "@/trips/money";
import { itemsBody, ReceiptItems, type ReceiptLine } from "@/trips/ReceiptItems";
import { SplitCard, splitBody, type Split } from "@/trips/SplitCard";
import type { Trip } from "@/trips/summary";
import { kindIcon } from "@/trips/kindIcons";
import { usePlanFields } from "@/trips/usePlanFields";
import { useRate } from "@/trips/useRate";
import {
  Button,
  choiceField,
  Input,
  ListGroup,
  ListRow,
  PickerFields,
  ScreenHeader,
  Text,
} from "@/ui";
import { Icon } from "@/ui/icons";

/** True when the platform knows the ISO 4217 code. */
function validCurrency(code: string): boolean {
  try {
    minorDigits(code);
    return true;
  } catch {
    return false;
  }
}

type Member = components["schemas"]["Member"];

const categories = ["food", "transport", "stay", "activity", "shopping", "other"] as const;
type Category = (typeof categories)[number];

/**
 * Add an expense in the trip's currency or another one (a suggested rate converts it, and the person
 * can type their own): who paid, and who shares it evenly, by amounts or by shares.
 */
export default function AddExpenseScreen() {
  const { t } = useTranslation();
  const { colors, fontFamily, radius } = useTheme();
  const { dayField } = usePlanFields();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  // One ID per form, so a retry or a queued resend can never add the expense twice.
  const expenseId = useRef(newId());
  const [trip, setTrip] = useState<Trip | undefined>();
  const [crew, setCrew] = useState<Member[]>([]);
  const [me, setMe] = useState<string | undefined>();
  const [payer, setPayer] = useState<string | undefined>();
  const [split, setSplit] = useState<Split | undefined>();
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<Category | undefined>();
  const [date, setDate] = useState<string | undefined>();
  const [currencyPick, setCurrencyPick] = useState<string | undefined>();
  const [otherCode, setOtherCode] = useState("");
  const [typedRate, setTypedRate] = useState("");
  const [typedFlip, setTypedFlip] = useState(false);
  const [open, setOpen] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const { choices } = useConsent();
  const scanning = usePlanGate("receiptScans", id);
  const [scan, setScan] = useState<"closed" | "open" | "reading" | "done">("closed");
  const [lines, setLines] = useState<ReceiptLine[] | undefined>();

  useEffect(() => {
    Promise.all([
      api.unwrap(api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } })),
      api.unwrap(api.GET("/v1/trips/{tripId}/members", { params: { path: { tripId: id } } })),
      api.unwrap(api.GET("/v1/me")),
    ])
      .then(([tripBody, { members }, meBody]) => {
        setTrip(tripBody);
        setCrew(members.filter((m) => m.status === "active"));
        setMe(meBody.id);
      })
      .catch(() => setError(t("addExpense.errors.generic")));
  }, [api, id, t]);

  const paidBy = payer ?? me;
  const shared: Split = split ?? {
    method: "equal",
    uids: crew.map((m) => m.uid),
    amounts: {},
    weights: {},
  };
  const who = (m: Member) =>
    m.uid === me ? t("addExpense.you") : m.displayName || t("members.former");

  const { start, end } = trip?.dates ?? {};
  const days = start && end ? daysInRange(start, end) : [];
  const chosen = date ?? (trip ? (days[0] ?? todayIn(trip.timeZone)) : undefined);

  const settlement = trip?.settlementCurrency;
  const options = [
    ...new Set([
      ...(settlement ? [settlement] : []),
      ...(trip?.destinations ?? []).flatMap((d) => defaultCurrency(d.countryCode) ?? []),
    ]),
  ];
  const typedCode = otherCode.trim().toUpperCase();
  const currency =
    currencyPick === "other"
      ? /^[A-Z]{3}$/.test(typedCode) && validCurrency(typedCode)
        ? typedCode
        : undefined
      : (currencyPick ?? settlement);
  const foreign = !!currency && !!settlement && currency !== settlement;

  const quote = useRate(foreign ? currency : undefined, settlement);
  const live = quote === "none" ? undefined : quote;
  useEffect(() => setTypedRate(""), [currency, settlement]);

  // The rate field asks the readable way round (dong for one rupee). It keeps the way it was typed
  // in, so a rate that arrives later never changes what the number means.
  const flip =
    typedRate === ""
      ? !!live && !!currency && !!settlement && readsBackwards(live.rate, currency, settlement)
      : typedFlip;
  const [rateOne, rateOther] = flip ? [settlement, currency] : [currency, settlement];
  const typedRatio =
    foreign && rateOne && rateOther ? rateFromMajor(typedRate, rateOne, rateOther) : undefined;
  const typed = typedRatio && flip ? flipRate(typedRatio) : typedRatio;
  const rate: RateRatio | undefined = typed ?? live?.rate;
  const minorNow = currency ? parseAmount(amount, currency) : undefined;
  const total = minorNow && (foreign ? rate && convertMinor(minorNow, rate) : minorNow);
  const locale = getLocales()[0]?.languageTag ?? "en";

  /** Reads a photo of a receipt and fills in the form. The person checks it and saves. */
  async function readReceipt(camera: boolean) {
    if (!camera && !choices.photos) return setError(t("share.errors.photosOff"));
    setError(undefined);
    try {
      const picked = await pickPhotos(1, { camera, longest: RECEIPT_LONGEST });
      if (picked === "denied") return setError(t("addExpense.scan.cameraOff"));
      if (!picked?.[0]) return;
      setScan("reading");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { File } = require("expo-file-system") as typeof import("expo-file-system");
      const { receipt } = await api.unwrap(
        api.POST("/v1/trips/{tripId}/expenses/receipt", {
          params: { path: { tripId: id } },
          body: { jpegBase64: await new File(picked[0]).base64() },
        }),
      );
      if (!receipt) {
        setScan("open");
        return setError(t("addExpense.scan.unreadable"));
      }
      const { currency: code, amountMinor } = receipt.total;
      if (options.includes(code)) setCurrencyPick(code);
      else {
        setCurrencyPick("other");
        setOtherCode(code);
      }
      setAmount(minorToText(amountMinor, code));
      if (receipt.merchant) setDescription(receipt.merchant);
      if (receipt.category) setCategory(receipt.category);
      if (receipt.date && days.includes(receipt.date)) setDate(receipt.date);
      setLines(
        receipt.items.length > 0
          ? receipt.items.map((item) => ({ ...item, currency: code, uids: crew.map((m) => m.uid) }))
          : undefined,
      );
      setScan("done");
    } catch (e) {
      // A plan limit opens the paywall by itself.
      if (e instanceof ApiError && e.status === 403) return setScan("closed");
      setScan("open");
      setError(
        t(
          e instanceof NetworkError
            ? "addExpense.errors.offline"
            : e instanceof ApiError && e.status === 503
              ? "addExpense.scan.unavailable"
              : "addExpense.errors.generic",
        ),
      );
    }
  }

  async function save() {
    if (!trip || !chosen || !paidBy || !settlement) return;
    if (!currency) return setError(t("addExpense.errors.currency"));
    if (foreign && !rate) return setError(t("addExpense.errors.rate"));
    const minor = parseAmount(amount, currency);
    if (!description.trim()) return setError(t("addExpense.errors.description"));
    if (minor === undefined) {
      return setError(t("addExpense.errors.amount", { digits: minorDigits(currency) }));
    }
    const splitting = lines
      ? itemsBody(lines, total ?? 0)
      : splitBody(shared, crew, total ?? 0, settlement);
    if (!splitting) {
      return setError(
        t(shared.method === "exact" ? "addExpense.errors.exact" : "addExpense.errors.sharers"),
      );
    }
    setBusy(true);
    setError(undefined);
    const body = {
      id: expenseId.current,
      description: description.trim(),
      ...(category ? { category } : null),
      paidByUid: paidBy,
      date: chosen,
      original: { amountMinor: minor, currency },
      ...(foreign && rate ? { rate } : null),
      split: splitting,
    };
    try {
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/expenses", { params: { path: { tripId: id } }, body }),
      );
      track("expense_added", {
        tripId: id,
        split: splitting.method,
        participants: splitting.parts.length,
        foreignCurrency: Boolean(foreign),
      });
      router.back();
    } catch (e) {
      if (e instanceof NetworkError) {
        // No connection: keep it on the phone and send it when the network is back.
        await queueExpense(id, body).then(
          () => router.back(),
          () => setError(t("addExpense.errors.offline")),
        );
      } else {
        setError(t("addExpense.errors.generic"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader
          title={t("addExpense.title")}
          backLabel={t("addExpense.back")}
          onBack={() => router.back()}
          scene="coins"
        />

        {trip && currency ? (
          <View style={{ gap: 8 }}>
            <ListGroup>
              <ListRow
                icon="camera"
                tint={colors.gold}
                label={t("addExpense.scan.open")}
                detail={t(
                  scan === "reading"
                    ? "addExpense.scan.reading"
                    : scan === "done"
                      ? "addExpense.scan.done"
                      : "addExpense.scan.hint",
                )}
                loading={scan === "reading"}
                selected={scan === "done"}
                onPress={() => scanning.run(() => setScan(scan === "open" ? "closed" : "open"))}
              />
              {scan === "open" ? (
                <ListRow
                  icon="camera"
                  label={t("addExpense.scan.camera")}
                  onPress={() => void readReceipt(true)}
                />
              ) : null}
              {scan === "open" ? (
                <ListRow
                  icon="film"
                  label={t("addExpense.scan.pick")}
                  onPress={() => void readReceipt(false)}
                />
              ) : null}
            </ListGroup>
            {scan === "open" ? <Text variant="caption">{t("addExpense.scan.privacy")}</Text> : null}
            {scan === "open" && error ? (
              <Text color="vermilion" accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={{ gap: 2 }}>
          <Text variant="caption" style={{ textAlign: "center" }}>
            {t("addExpense.amount")}
          </Text>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
            }}
          >
            {currency ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("addExpense.changeCurrency", { currency })}
                onPress={() => {
                  Keyboard.dismiss();
                  setOpen(open === "currency" ? undefined : "currency");
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  minHeight: 44,
                  paddingHorizontal: 14,
                  borderRadius: radius.button,
                  backgroundColor: colors.surface,
                }}
              >
                <Text variant="bodyStrong">{currency}</Text>
                <Icon name="down" size={14} color={colors.ink} />
              </Pressable>
            ) : null}
            <TextInput
              accessibilityLabel={t("addExpense.amountLabel", { currency: currency ?? "" })}
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              maxLength={14}
              placeholder="0"
              placeholderTextColor={colors.muted}
              style={{
                flexShrink: 1,
                minWidth: 90,
                minHeight: 64,
                paddingVertical: 0,
                color: colors.ink,
                fontFamily: fontFamily.display,
                fontSize: 44,
              }}
            />
          </View>
        </View>
        {currencyPick === "other" ? (
          <Input
            label={t("addExpense.otherCurrencyLabel")}
            value={otherCode}
            onChangeText={setOtherCode}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={3}
          />
        ) : null}

        {foreign && currency && settlement && rateOne && rateOther ? (
          <View style={{ gap: 6 }}>
            {rate ? (
              <Text accessibilityLiveRegion="polite">
                {t(
                  typed ? "addExpense.rateYours" : "addExpense.rateSuggested",
                  rateSides(rate, currency, settlement, locale),
                )}
              </Text>
            ) : quote === "none" ? (
              <Text accessibilityLiveRegion="polite">
                {t("addExpense.rateMissing", { from: currency, to: settlement })}
              </Text>
            ) : (
              <Text color="muted">{t("addExpense.rateLoading")}</Text>
            )}
            {live && !typed ? <Text variant="caption">{rateAge(live, t, locale)}</Text> : null}
            {rate && minorNow ? (
              <Text variant="bodyStrong">
                {t("addExpense.converted", {
                  amount: formatMoney(convertMinor(minorNow, rate), settlement, locale),
                })}
              </Text>
            ) : null}
            <Input
              label={t("addExpense.rateInput", { from: rateOne, to: rateOther })}
              value={typedRate}
              onChangeText={(text) => {
                setTypedFlip(flip);
                setTypedRate(text);
              }}
              keyboardType="decimal-pad"
              maxLength={14}
              placeholder={
                live
                  ? String(
                      Number(
                        rateToMajor(
                          flip ? flipRate(live.rate) : live.rate,
                          rateOne,
                          rateOther,
                        ).toPrecision(6),
                      ),
                    )
                  : ""
              }
            />
          </View>
        ) : null}

        <Input
          label={t("addExpense.descriptionLabel")}
          placeholder={t("addExpense.descriptionHint")}
          value={description}
          onChangeText={setDescription}
          maxLength={120}
        />

        <PickerFields
          open={open}
          onOpen={setOpen}
          fields={[
            choiceField({
              key: "currency",
              label: t("addExpense.currencyLabel"),
              icon: "wallet",
              options: [...options, "other"].map((c) => ({
                key: c,
                label: c === "other" ? t("addExpense.otherCurrency") : c,
              })),
              value: currencyPick ?? settlement,
              onChange: setCurrencyPick,
            }),
            choiceField({
              key: "category",
              label: t("addExpense.categoryLabel"),
              icon: kindIcon(category),
              options: categories.map((c) => ({ key: c, label: t(`addExpense.categories.${c}`) })),
              value: category,
              onChange: setCategory,
              empty: t("addExpense.noCategory"),
              onClear: () => setCategory(undefined),
            }),
            ...(days.length > 1 ? [dayField({ days, value: chosen, onChange: setDate })] : []),
            ...(crew.length > 1
              ? [
                  choiceField({
                    key: "payer",
                    label: t("addExpense.paidByLabel"),
                    icon: "person",
                    options: crew.map((m) => ({ key: m.uid, label: who(m) })),
                    value: paidBy,
                    onChange: setPayer,
                  }),
                ]
              : []),
          ]}
        />
        {crew.length > 1 && settlement && lines ? (
          <ReceiptItems
            lines={lines}
            onChange={setLines}
            crew={crew}
            who={who}
            total={total}
            currency={settlement}
            locale={locale}
          />
        ) : crew.length > 1 && settlement ? (
          <SplitCard
            crew={crew}
            who={who}
            split={shared}
            onChange={setSplit}
            total={total}
            currency={settlement}
            locale={locale}
          />
        ) : null}
        {error && scan !== "open" ? (
          <Text color="vermilion" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
        <Button label={t("addExpense.save")} fullWidth loading={busy} onPress={() => void save()} />
      </ScrollView>
    </SafeAreaView>
  );
}
