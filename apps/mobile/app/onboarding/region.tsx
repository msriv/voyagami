import {
  defaultCurrency,
  defaultUnits,
  firstWeekday,
  regionName,
  searchRegions,
  unitOptions,
  type Units,
} from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { NetworkError } from "@voyagami/api-client";

import { useAuth, withDetail } from "@/auth";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { useProfile } from "@/profile";
import { Button, Chip, Input, ListGroup, ListRow, Scene, Sheet, Text } from "@/ui";
import { trackOnceOn } from "@/analytics/track";
import { Icon } from "@/ui/icons";

const maxShown = 40;

export default function RegionScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const { api, onboarded } = useAuth();
  const profile = useProfile();
  const tag = getLocales()[0]?.languageTag ?? "en";
  // Starts from what is saved, or from the phone on first run.
  const [region, setRegion] = useState<string | null>(profile.region);
  const [currency, setCurrency] = useState(profile.currency);
  const [units, setUnits] = useState<Units>(profile.units);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const results = searchRegions(query, tag);
  const currencyOk = /^[A-Z]{3}$/.test(currency);

  function choose(code: string) {
    setRegion(code);
    setCurrency(defaultCurrency(code) ?? "");
    setUnits(defaultUnits(code, tag));
    setPicking(false);
    setQuery("");
  }

  async function save() {
    if (!region) return;
    setBusy(true);
    setError(undefined);
    try {
      const saved = await api.unwrap(
        api.PATCH("/v1/me", {
          body: {
            homeRegion: region,
            homeCurrency: currency,
            regionSource: "confirmed",
            units: { ...units, firstWeekday: firstWeekday(tag) },
          },
        }),
      );
      await profile.reload();
      // Changing it later from Profile goes back; first run carries on to the next step.
      if (onboarded) router.back();
      else {
        trackOnceOn("onboarding_step_completed", { step: "region", skipped: false });
        router.replace(saved.displayName ? "/onboarding/style" : "/onboarding/name");
      }
    } catch (e) {
      setError(
        withDetail(
          t(e instanceof NetworkError ? "signIn.errors.offline" : "signIn.errors.generic"),
          e,
          true,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  const choice = <K extends keyof Units>(key: K, options: readonly Units[K][], label: string) => (
    <View style={{ gap: 8 }}>
      <Text variant="bodyStrong">{label}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {options.map((value) => (
          <Chip
            key={value}
            label={t(`onboarding.region.unit.${value}`)}
            selected={units[key] === value}
            onPress={() => setUnits((u) => ({ ...u, [key]: value }))}
          />
        ))}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 24 }}>
        <View style={{ gap: 8 }}>
          <View style={{ marginHorizontal: -24, marginTop: -24 }}>
            <Scene name="map" />
          </View>
          <Text variant="display" heading>
            {t("onboarding.region.title")}
          </Text>
          <Text color="muted">
            {t(region ? "onboarding.region.intro" : "onboarding.region.introNone")}
          </Text>
        </View>
        <ListGroup title={t("onboarding.region.homeRegion")}>
          <ListRow
            label={region ? regionName(region, tag) : t("onboarding.region.notSet")}
            accessibilityLabel={t(region ? "onboarding.region.change" : "onboarding.region.choose")}
            detail={t(region ? "onboarding.region.change" : "onboarding.region.choose")}
            icon="home"
            onPress={() => setPicking(true)}
          />
        </ListGroup>
        {region ? (
          <>
            <Input
              label={t("onboarding.region.currency")}
              hint={t("onboarding.region.currencyHint")}
              value={currency}
              onChangeText={(text) => setCurrency(text.toUpperCase().replace(/[^A-Z]/g, ""))}
              autoCapitalize="characters"
              maxLength={3}
              error={currency && !currencyOk ? t("onboarding.region.currencyError") : undefined}
            />
            {choice("distance", unitOptions.distance, t("onboarding.region.distanceLabel"))}
            {choice(
              "temperature",
              unitOptions.temperature,
              t("onboarding.region.temperatureLabel"),
            )}
            {choice("clock", unitOptions.clock, t("onboarding.region.clockLabel"))}
          </>
        ) : null}
        {error ? (
          <Text color="vermilion" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Button
          label={t("onboarding.region.continue")}
          onPress={() => void save()}
          loading={busy}
          disabled={!region || !currencyOk}
          fullWidth
        />
      </ScrollView>
      <Sheet
        visible={picking}
        onClose={() => setPicking(false)}
        title={t("onboarding.region.pickTitle")}
        closeLabel={t("onboarding.region.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <Input
          label={t("onboarding.region.search")}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
        />
        <ListGroup>
          {results.slice(0, maxShown).map((r) => (
            <ListRow
              key={r.code}
              label={r.name}
              icon="flag"
              selected={r.code === region}
              onPress={() => choose(r.code)}
            />
          ))}
        </ListGroup>
        {results.length === 0 ? <Text color="muted">{t("onboarding.region.noMatch")}</Text> : null}
        {results.length > maxShown ? (
          <Text color="muted">{t("onboarding.region.keepTyping")}</Text>
        ) : null}
      </Sheet>
    </SafeAreaView>
  );
}
