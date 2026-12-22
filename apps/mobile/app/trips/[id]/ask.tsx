import { ApiError } from "@voyagami/api-client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { track } from "@/analytics/track";
import { CardFan } from "@/ask/CardFan";
import { Deck } from "@/ask/Deck";
import type { Find } from "@/ask/FindCard";
import { Finds } from "@/ask/Finds";
import { IdeaPicker } from "@/ask/IdeaPicker";
import { isIdea } from "@/ask/ideas";
import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { daysInRange } from "@/trips/dates";
import { SetDates } from "@/trips/SetDates";
import { Button, ScreenHeader, Text } from "@/ui";

type Step = "ideas" | "dealing" | "failed" | "deck" | "finds";

/**
 * Ask: tap an idea or say what you want, and get a deck of places most people miss, each with its photo,
 * its true story and why it suits you. Swipe to keep or skip. Nothing is added until the person says so.
 */
export default function AskScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { id, idea } = useLocalSearchParams<{ id: string; idea?: string }>();
  const [step, setStep] = useState<Step>("ideas");
  const [prompt, setPrompt] = useState("");
  const [finds, setFinds] = useState<Find[]>([]);
  const [kept, setKept] = useState<Find[]>([]);
  const [added, setAdded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState<number | undefined>();
  const [note, setNote] = useState<string | undefined>();
  const [noDates, setNoDates] = useState(false);
  const seen = useRef(new Set<string>());

  async function ask(words: string) {
    setPrompt(words);
    setNote(undefined);
    setAdded(false);
    setStep("dealing");
    try {
      const d = await api.unwrap(
        api.POST("/v1/trips/{tripId}/ask/drafts", {
          params: { path: { tripId: id } },
          // The server takes 200 at most.
          body: { prompt: words, exclude: [...seen.current].slice(-200) },
        }),
      );
      const all = d.days.flatMap((day) => day.items.map((item) => ({ ...item, day: day.day })));
      setRemaining(d.remaining);
      if (all.length === 0) {
        setNote(
          t(d.loading ? "ask.gathering" : d.covered === false ? "ask.notCovered" : "ask.nothing"),
        );
        return setStep("ideas");
      }
      all.forEach((f) => seen.current.add(f.placeId));
      setFinds([...all.filter((f) => !f.wildCard), ...all.filter((f) => f.wildCard)]);
      setStep("deck");
    } catch (e) {
      // A used-up limit opens the paywall by itself; only other problems need words here.
      const limit = e instanceof Error && "code" in e && e.code === "limit_reached";
      setNote(t(limit ? "ask.limit" : e instanceof ApiError ? "ask.errorBody" : "ask.offline"));
      setStep(limit ? "ideas" : "failed");
    }
  }

  // An idea tapped on Home or the trip page starts at once, and only once.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !isIdea(idea)) return;
    started.current = true;
    void ask(t(`ask.ideas.${idea}.prompt`));
  });

  async function add() {
    setBusy(true);
    setNote(undefined);
    setNoDates(false);
    let count = 0;
    try {
      const trip = await api.unwrap(
        api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } }),
      );
      const start = trip.dates?.start;
      if (!start) return setNoDates(true);
      const dates = daysInRange(start, trip.dates?.end ?? start, 366);
      for (const find of kept) {
        // Days past the end of the trip land on its last day.
        const date = dates[Math.min(find.day, dates.length) - 1] ?? start;
        await api.unwrap(
          api.POST("/v1/trips/{tripId}/stops", {
            params: { path: { tripId: id } },
            body: { date, place: { placeId: find.placeId } },
          }),
        );
        count += 1;
      }
      track("ask_draft_accepted", { tripId: id, kept: count });
      setAdded(true);
      setNote(t("ask.added", { count }));
    } catch {
      setKept((k) => k.slice(count)); // trying again must not add the first ones twice
      setNote(t("ask.addError"));
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <ScreenHeader title={t("ask.title")} backLabel={t("ask.back")} onBack={() => router.back()} />
  );
  if (step === "deck") {
    return (
      <SafeAreaView
        edges={["top", "left", "right"]}
        style={{ flex: 1, backgroundColor: colors.washi }}
      >
        <View style={{ paddingHorizontal: 20, paddingVertical: 12 }}>{header}</View>
        <Deck
          finds={finds}
          onDone={(k) => {
            setKept(k);
            setStep("finds");
          }}
        />
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, padding: 20, gap: 18 }}
        keyboardShouldPersistTaps="handled"
      >
        {header}
        {step === "dealing" ? (
          <View
            accessibilityLiveRegion="polite"
            style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 22 }}
          >
            <CardFan size={170} />
            <Text variant="display" style={{ textAlign: "center" }}>
              {t("ask.working")}
            </Text>
            <Text color="muted" style={{ textAlign: "center" }}>
              {t("ask.workingBody")}
            </Text>
          </View>
        ) : step === "failed" ? (
          <View
            accessibilityLiveRegion="polite"
            style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 22 }}
          >
            <CardFan size={170} />
            <Text variant="display" style={{ textAlign: "center" }}>
              {t("ask.error")}
            </Text>
            <Text color="muted" style={{ textAlign: "center" }}>
              {note}
            </Text>
            <Button label={t("ask.retry")} fullWidth onPress={() => void ask(prompt)} />
            <Button
              label={t("ask.restart")}
              variant="ghost"
              fullWidth
              onPress={() => {
                setNote(undefined);
                setStep("ideas");
              }}
            />
          </View>
        ) : step === "finds" ? (
          <Finds
            kept={kept}
            added={added}
            busy={busy}
            note={note}
            fix={
              noDates ? (
                <SetDates tripId={id} note={t("ask.noDates")} onReturn={() => void add()} />
              ) : null
            }
            remaining={remaining}
            onAdd={() => void add()}
            onPlan={() => router.replace(`/trips/${id}/itinerary`)}
            onMore={() => void ask(prompt)}
            onRestart={() => {
              setNote(undefined);
              setStep("ideas");
            }}
          />
        ) : (
          <>
            {note ? <Text accessibilityLiveRegion="polite">{note}</Text> : null}
            <IdeaPicker onAsk={(words) => void ask(words)} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
