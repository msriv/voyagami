import { formatMoney, minorDigits } from "@voyagami/locale";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { NetworkError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { InviteCard } from "@/trips/InviteCard";
import { parseAmount } from "@/trips/money";
import type { Trip } from "@/trips/summary";
import { Button, IconButton, Scene, Text, useLargeText } from "@/ui";
import { Icon } from "@/ui/icons";

/** Steps 2 and 3 of a new trip: who is coming, then a budget. The trip exists already, so both can be skipped. */
export default function StartTripScreen() {
  const { t } = useTranslation();
  const { colors, fontFamily, hitArea, radius } = useTheme();
  const large = useLargeText();
  const { api } = useAuth();
  const { locale } = useProfile();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [trip, setTrip] = useState<Trip | undefined>();
  const [travellers, setTravellers] = useState(1);
  const [step, setStep] = useState<2 | 3>(2);
  const [scope, setScope] = useState<"perPerson" | "group">("perPerson");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = { path: { tripId: id } };
    api
      .unwrap(api.GET("/v1/trips/{tripId}", { params }))
      .then(setTrip)
      // Nothing here is needed for the trip, so go to it. Its own page says what is wrong.
      .catch(() => router.replace(`/trips/${id}`));
  }, [api, id, router]);

  useEffect(() => {
    if (step !== 3) return;
    // Someone may have joined while the code was on screen.
    api
      .unwrap(api.GET("/v1/trips/{tripId}/members", { params: { path: { tripId: id } } }))
      .then((r) => setTravellers(r.members.filter((m) => m.status === "active").length))
      .catch(() => undefined);
  }, [api, id, step]);

  const done = () => router.replace(`/trips/${id}`);
  const currency = trip?.settlementCurrency ?? "";
  const minor = trip ? parseAmount(amount, currency) : undefined;

  async function saveBudget() {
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
      done();
    } catch (e) {
      setError(t(e instanceof NetworkError ? "money.errors.offline" : "money.errors.generic"));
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
          contentContainerStyle={{ padding: 20, gap: 18, flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            {step === 3 ? (
              <IconButton
                accessibilityLabel={t("startTrip.back")}
                variant="secondary"
                onPress={() => setStep(2)}
                style={{ borderRadius: radius.pill }}
              >
                <Icon name="back" color={colors.ink} />
              </IconButton>
            ) : null}
            <Text variant="caption" style={{ flex: 1 }}>
              {t("newTrip.step", { n: step })}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("startTrip.skip")}
              onPress={() => (step === 2 ? setStep(3) : done())}
              style={{
                minHeight: hitArea.min,
                minWidth: hitArea.min,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text variant="bodyStrong" color="link">
                {t("startTrip.skip")}
              </Text>
            </Pressable>
          </View>
          <View style={{ marginHorizontal: -20 }}>
            <Scene name={step === 2 ? "camp" : "coins"} height={130} />
          </View>
          <View style={{ gap: 6 }}>
            <Text variant="display" heading>
              {t(step === 2 ? "startTrip.who" : "startTrip.budget")}
            </Text>
            <Text color="muted">
              {t(step === 2 ? "startTrip.whoHint" : "startTrip.budgetHint")}
            </Text>
          </View>

          {trip && step === 2 ? <InviteCard tripId={id} tripTitle={trip.title} /> : null}

          {trip && step === 3 ? (
            <>
              <View
                accessibilityRole="radiogroup"
                style={{
                  alignSelf: "flex-start",
                  flexDirection: "row",
                  flexWrap: "wrap",
                  backgroundColor: colors.surface,
                  borderRadius: 24,
                  padding: 4,
                }}
              >
                {(["perPerson", "group"] as const).map((k) => (
                  <Pressable
                    key={k}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: k === scope }}
                    onPress={() => setScope(k)}
                    style={{
                      minHeight: hitArea.min,
                      paddingHorizontal: 16,
                      borderRadius: 20,
                      justifyContent: "center",
                      backgroundColor: k === scope ? colors.night : "transparent",
                    }}
                  >
                    <Text variant="bodyStrong" color={k === scope ? "white" : "ink"}>
                      {t(`startTrip.scopes.${k}`)}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <View
                style={{
                  alignItems: "center",
                  gap: 6,
                  padding: 20,
                  borderRadius: 28,
                  backgroundColor: colors.surface,
                }}
              >
                <Text variant="caption">{t("money.budget.amountLabel", { currency })}</Text>
                <TextInput
                  accessibilityLabel={t("money.budget.amountLabel", { currency })}
                  value={amount}
                  onChangeText={(v) => {
                    setAmount(v);
                    setError(undefined);
                  }}
                  keyboardType="decimal-pad"
                  maxLength={14}
                  placeholder="0"
                  placeholderTextColor={colors.muted}
                  style={{
                    alignSelf: "stretch",
                    minHeight: 64,
                    paddingVertical: 0,
                    textAlign: "center",
                    color: colors.ink,
                    fontFamily: fontFamily.display,
                    fontSize: large ? 26 : 44,
                  }}
                />
                {minor !== undefined && scope === "perPerson" ? (
                  <Text variant="bodyStrong" style={{ textAlign: "center" }}>
                    {t("startTrip.total", {
                      count: travellers,
                      total: formatMoney(minor * travellers, currency, locale),
                    })}
                  </Text>
                ) : null}
              </View>
              <Text variant="caption">{t("startTrip.seen")}</Text>
            </>
          ) : null}

          {error ? (
            <Text color="vermilion" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <View style={{ flexGrow: 1 }} />
          <Button
            label={t(step === 2 ? "startTrip.next" : "startTrip.finish")}
            variant="dark"
            fullWidth
            loading={busy}
            disabled={!trip}
            onPress={() => (step === 2 ? setStep(3) : void saveBudget())}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
