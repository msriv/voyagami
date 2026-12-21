import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { DemoCrew, DemoJournal, DemoMoney, DemoStopRow } from "@/demo/DemoPieces";
import { DEMO_COUNTRY, DEMO_DAYS } from "@/demo/demoTrip";
import { useTranslation } from "@/i18n";
import { PlacePhoto } from "@/photos/PlacePhoto";
import { useCityPhotos } from "@/photos/useCityPhotos";
import { useTheme } from "@/theme";
import { countryName } from "@/trips/destinations";
import { Button, Chip, IconButton, RiseIn, RouteDoodle, Text, WavePattern } from "@/ui";
import { Icon } from "@/ui/icons";

/** The bundled sample trip, opened from the tour or the empty home screen. Read-only, works offline. */
export default function DemoTripScreen() {
  const cityPhoto = useCityPhotos();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const [day, setDay] = useState(0);
  const current = DEMO_DAYS[day] ?? DEMO_DAYS[0];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.indigo }}>
      <ScrollView style={{ backgroundColor: colors.washi }} contentContainerStyle={{ flexGrow: 1 }}>
        <View
          style={{
            backgroundColor: colors.indigo,
            borderBottomLeftRadius: 32,
            borderBottomRightRadius: 32,
            overflow: "hidden",
          }}
        >
          <WavePattern opacity={0.09} />
          <View>
            <PlacePhoto
              photo={cityPhoto([{ name: t("demo.places"), countryCode: DEMO_COUNTRY }])}
              height={210}
              fallback="bay"
              ground={colors.indigo}
            />
            <View
              pointerEvents="box-none"
              style={{
                position: "absolute",
                top: 16,
                left: 16,
                right: 16,
                flexDirection: "row",
                justifyContent: "space-between",
              }}
            >
              <IconButton
                accessibilityLabel={t("demo.back")}
                variant="secondary"
                onPress={() => router.back()}
              >
                <Icon name="back" color={colors.ink} />
              </IconButton>
              <View
                style={{
                  alignSelf: "center",
                  backgroundColor: colors.gold,
                  borderRadius: 99,
                  paddingHorizontal: 12,
                  paddingVertical: 5,
                }}
              >
                <Text variant="caption" color="ink" style={{ fontWeight: "800" }}>
                  {t("demo.badge").toUpperCase()}
                </Text>
              </View>
            </View>
          </View>
          <View style={{ padding: 20, paddingTop: 6, gap: 12 }}>
            <RiseIn style={{ gap: 6 }}>
              <Text
                variant="caption"
                color="white"
                style={{ fontWeight: "800", letterSpacing: 1.5 }}
              >
                {countryName(DEMO_COUNTRY).toUpperCase()}
              </Text>
              <Text
                variant="display"
                color="white"
                heading
                style={{ fontSize: 34, lineHeight: 36 }}
              >
                {t("demo.title")}
              </Text>
              <Text color="white">{t("demo.places")}</Text>
            </RiseIn>
            <RiseIn delay={120} style={{ alignItems: "center" }}>
              <RouteDoodle onDark width={260} />
            </RiseIn>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <DemoCrew ring={colors.indigo} />
              <Text variant="caption" color="white" style={{ flex: 1 }}>
                {t("demo.crewTitle")}
              </Text>
            </View>
          </View>
        </View>

        <View style={{ padding: 20, gap: 16 }}>
          <Text variant="caption" accessibilityLiveRegion="polite">
            {t("demo.note")}
          </Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {DEMO_DAYS.map((d, i) => (
              <Chip
                key={d.key}
                label={t("demo.dayTab", { n: i + 1 })}
                selected={i === day}
                onPress={() => setDay(i)}
              />
            ))}
          </View>
          {/* Keyed by day so the stops rise in again when the day changes. */}
          <View key={current?.key} style={{ gap: 10 }}>
            <Text variant="title" heading>
              {t(`demo.days.${current?.key ?? "d1"}` as const)}
            </Text>
            {current?.stops.map((stop, i) => (
              <RiseIn key={stop.key} delay={i * 70}>
                <DemoStopRow stop={stop} />
              </RiseIn>
            ))}
          </View>

          <RiseIn delay={200} style={{ gap: 8 }}>
            <Text variant="title" heading>
              {t("demo.moneyTitle")}
            </Text>
            <DemoMoney />
          </RiseIn>

          <RiseIn delay={260} style={{ gap: 8 }}>
            <Text variant="title" heading>
              {t("demo.journalTitle")}
            </Text>
            <DemoJournal />
          </RiseIn>

          <Button
            label={t("demo.planOwn")}
            icon="plus"
            fullWidth
            onPress={() => router.push("/trips/new")}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
