import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "expo-router";
import { View } from "react-native";

import { useAuth } from "@/auth";
import { DemoCrew, DemoJournal, DemoMoney, DemoStopRow } from "@/demo/DemoPieces";
import { DEMO_DAYS } from "@/demo/demoTrip";
import { loadTour, saveTour } from "@/auth/tokenStore";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Button, IconButton, RiseIn, RouteDoodle, Text } from "@/ui";
import { Icon } from "@/ui/icons";

/** Keys under `tour.steps` in the strings. One card per step, in order. */
export const TOUR_STEPS = ["trip", "days", "crew", "money", "journal"] as const;

interface TourApi {
  /** Starts the tour again from the first step. */
  restart: () => void;
}

const Tour = createContext<TourApi | undefined>(undefined);

export function useTour(): TourApi {
  const api = useContext(Tour);
  if (!api) throw new Error("useTour must be used inside TourProvider");
  return api;
}

/**
 * A short tour of coach cards over the real screens. A card floats above the screen instead of
 * pointing at one control, so it cannot land in the wrong place when the layout changes, and it
 * never blocks what is underneath. It can be skipped at any step and remembers where it stopped.
 */
export function TourProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const { status, onboarded } = useAuth();
  const [step, setStep] = useState<number | "done" | undefined>();

  useEffect(() => {
    let alive = true;
    void loadTour()
      .catch(() => "done" as const)
      .then((saved) => alive && setStep(saved ?? 0));
    return () => {
      alive = false;
    };
  }, []);

  const move = useCallback((next: number | "done") => {
    setStep(next);
    void saveTour(next).catch(() => undefined);
  }, []);
  const api = useMemo(() => ({ restart: () => move(0) }), [move]);

  const showing =
    status === "signedIn" &&
    onboarded &&
    typeof step === "number" &&
    pathname !== "/onboarding/name";
  const key = typeof step === "number" ? TOUR_STEPS[step] : undefined;
  const last = typeof step === "number" && step === TOUR_STEPS.length - 1;

  return (
    <Tour.Provider value={api}>
      {children}
      {showing && key !== undefined && typeof step === "number" ? (
        <View
          pointerEvents="box-none"
          style={{ position: "absolute", left: 16, right: 16, bottom: 96 }}
        >
          {/* Keyed by step so each card rises in as the tour moves on. */}
          <RiseIn
            key={key}
            style={{
              backgroundColor: colors.indigo,
              borderRadius: 24,
              padding: 16,
              gap: 10,
            }}
          >
            <View
              accessibilityLiveRegion="polite"
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <Text variant="caption" color="white" style={{ flex: 1, fontWeight: "800" }}>
                {t("tour.progress", { n: step + 1, total: TOUR_STEPS.length })}
              </Text>
              <IconButton accessibilityLabel={t("tour.skip")} onPress={() => move("done")}>
                <Icon name="close" color={colors.white} />
              </IconButton>
            </View>
            <Text variant="bodyStrong" color="white" heading>
              {t(`tour.steps.${key}.title`)}
            </Text>
            <Text color="white">{t(`tour.steps.${key}.body`)}</Text>
            <TourPreview step={key} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              {step > 0 ? (
                <IconButton
                  accessibilityLabel={t("tour.back")}
                  variant="secondary"
                  onPress={() => move(step - 1)}
                >
                  <Icon name="back" color={colors.ink} />
                </IconButton>
              ) : null}
              <Button
                label={t("tour.sample")}
                icon="play"
                variant="secondary"
                style={{ flex: 1 }}
                onPress={() => router.push("/demo")}
              />
              <IconButton
                accessibilityLabel={last ? t("tour.finish") : t("tour.next")}
                variant="accent"
                onPress={() => move(last ? "done" : step + 1)}
              >
                <Icon name={last ? "check" : "forward"} color={colors.ink} />
              </IconButton>
            </View>
          </RiseIn>
        </View>
      ) : null}
    </Tour.Provider>
  );
}

/** A small piece of the bundled sample trip that shows what the step is talking about. */
function TourPreview({ step }: { step: (typeof TOUR_STEPS)[number] }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  switch (step) {
    case "trip":
      return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <RouteDoodle onDark width={140} />
          <Text variant="bodyStrong" color="white" style={{ flex: 1 }}>
            {t("demo.title")}
          </Text>
        </View>
      );
    case "days":
      return (
        <View style={{ gap: 6 }}>
          {DEMO_DAYS[0]?.stops.slice(0, 2).map((stop) => (
            <DemoStopRow key={stop.key} stop={stop} compact />
          ))}
        </View>
      );
    case "crew":
      return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <DemoCrew ring={colors.indigo} />
          <Text variant="caption" color="white" style={{ flex: 1 }}>
            {t("demo.crewTitle")}
          </Text>
        </View>
      );
    case "money":
      return <DemoMoney compact />;
    case "journal":
      return <DemoJournal />;
  }
}
