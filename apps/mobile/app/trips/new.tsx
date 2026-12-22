import { useLocalSearchParams, useRouter } from "expo-router";
import { track } from "@/analytics/track";
import { useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { signInErrorKey, useAuth, withDetail } from "@/auth";
import { reportError } from "@/logging/remoteLog";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { PlacePhoto } from "@/photos/PlacePhoto";
import { useCityPhotos } from "@/photos/useCityPhotos";
import { useTheme } from "@/theme";
import { tripCountries } from "@/trips/countries";
import { countryName, suggestedDestinations } from "@/trips/destinations";
import { addFirstJobs } from "@/trips/firstJobs";
import { StopsField, toDestination, type PickedStop } from "@/trips/StopsField";
import { datesOf, TripDatesField, type When } from "@/trips/TripDatesField";
import { Button, IconButton, Input, Text } from "@/ui";
import { Icon } from "@/ui/icons";

/** The place Explore sent: the name of one we suggest, or a found one written out. */
function startingStops(destination: string | undefined): PickedStop[] {
  if (!destination?.startsWith("{")) {
    return suggestedDestinations.filter((d) => d.name === destination);
  }
  try {
    const d = JSON.parse(destination) as PickedStop;
    // A link can hold anything; the server checks the rest when the trip is saved.
    return [d.name, d.countryCode, d.timeZone].every((v) => typeof v === "string") ? [d] : [];
  } catch {
    return [];
  }
}

/** "Asia/Makassar" as people say it: Makassar. */
const zoneCity = (d: PickedStop) => d.timeZone.split("/").at(-1)?.replace(/_/g, " ") ?? "";

export default function NewTripScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const { api } = useAuth();
  const { locale: tag, currency: homeCurrency } = useProfile();

  const { destination } = useLocalSearchParams<{ destination?: string }>();
  const [stops, setStops] = useState<PickedStop[]>(() => startingStops(destination));
  const [when, setWhen] = useState<When>({ mode: "dates", range: {}, days: 7 });
  const [name, setName] = useState("");
  // Until the person types one, the trip's money follows their home currency.
  const [typedCurrency, setCurrency] = useState<string | undefined>();
  const currency = typedCurrency ?? homeCurrency;
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const cityPhoto = useCityPhotos();
  const first = stops[0];
  const { region } = useProfile();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const titleY = useRef(0);
  // The trip runs on one clock: the first stop's, unless that is a country with several.
  const clock = stops.find((d) => !d.severalTimeZones) ?? first;
  const several = clock?.severalTimeZones ? clock : undefined;
  const abroad = tripCountries(stops, []).filter((c) => region && c !== region);
  const foreign = abroad.map(countryName).join(t("home.listSeparator"));

  async function save() {
    const code = currency.trim().toUpperCase();
    const dates = datesOf(when);
    const problem = !first
      ? t("newTrip.errors.noStops")
      : !dates
        ? t("newTrip.errors.noDates")
        : !/^[A-Z]{3}$/.test(code)
          ? t("newTrip.errors.badCurrency")
          : undefined;
    setError(problem);
    if (problem || !first || !dates) return;
    setBusy(true);
    try {
      const created = await api.unwrap(
        api.POST("/v1/trips", {
          body: {
            title: name.trim() || t("newTrip.defaultName", { place: first.name }),
            destinations: stops.map(toDestination),
            dates,
            timeZone: (clock ?? first).timeZone,
            settlementCurrency: code,
          },
        }),
      );
      track("trip_created", { tripId: created.id, destinations: stops.length, source: "home" });
      if (foreign) {
        void addFirstJobs(
          api,
          created.id,
          (["visa", "money", "sim", "adapter"] as const).map((k) =>
            t(`newTrip.jobs.${k}`, { country: foreign }),
          ),
        );
      }
      router.replace(`/trips/${created.id}/start`);
    } catch (e) {
      reportError("create-trip", e);
      const key = signInErrorKey(e);
      setError(
        withDetail(
          t(key === "offline" ? "newTrip.errors.offline" : "newTrip.errors.generic"),
          e,
          true,
        ),
      );
    } finally {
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
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 20, gap: 20 }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <IconButton
              accessibilityLabel={t("newTrip.close")}
              variant="secondary"
              onPress={() => router.back()}
            >
              <Icon name="close" color={colors.ink} />
            </IconButton>
            <Text variant="caption" color="muted" style={{ flex: 1, textAlign: "center" }}>
              {t("newTrip.step", { n: 1 })}
            </Text>
            <View style={{ width: 44 }} />
          </View>
          <View style={{ marginHorizontal: -20 }}>
            <PlacePhoto
              // The first place picked shows itself here; until then there is a road to somewhere.
              photo={first ? cityPhoto(stops) : null}
              height={first ? 190 : 120}
              fallback="road"
              ground={colors.washi}
            />
          </View>

          <View style={{ gap: 12 }} onLayout={(e) => (titleY.current = e.nativeEvent.layout.y)}>
            <Text variant="display" heading style={{ fontSize: 32 }}>
              {t("newTrip.title")}
            </Text>
            <StopsField
              stops={stops}
              onChange={(next) => {
                setStops(next);
                setError(undefined);
              }}
              onFocus={() => scroll.current?.scrollTo({ y: titleY.current - 12 })}
            />
            {foreign ? (
              <View
                style={{
                  backgroundColor: `${colors.link}1A`,
                  borderRadius: 16,
                  padding: 14,
                }}
              >
                <Text variant="body" style={{ color: colors.link }}>
                  {t("newTrip.international", { country: foreign })}
                </Text>
              </View>
            ) : null}
            {several ? (
              <Text color="muted" accessibilityLiveRegion="polite">
                {t("newTrip.clockSeveral", { place: several.name, zone: zoneCity(several) })}
              </Text>
            ) : clock && stops.some((d) => d.timeZone !== clock.timeZone) ? (
              <Text color="muted">{t("newTrip.clock", { place: clock.name })}</Text>
            ) : null}
          </View>

          <TripDatesField value={when} onChange={setWhen} locale={tag} />

          <Input
            label={t("newTrip.nameLabel")}
            hint={t("newTrip.nameHint")}
            value={name}
            onChangeText={setName}
            maxLength={80}
          />
          <Input
            label={t("newTrip.currencyLabel")}
            hint={t("newTrip.currencyHint")}
            value={currency}
            onChangeText={(v) => setCurrency(v.toUpperCase())}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={3}
          />

          {error ? (
            <Text color="vermilion" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <Button
            label={t("newTrip.save")}
            variant="dark"
            fullWidth
            loading={busy}
            onPress={save}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
