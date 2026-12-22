import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NetworkError } from "@voyagami/api-client";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Toast } from "@/ui";
import { Icon } from "@/ui/icons";

import { type Added, dismissAdded, lastAdded, onAdded } from "./added";

const SHOWN_MS = 8000;
/** Someone who comes back to the trip later has seen it, or no longer needs it. */
const STALE_MS = 60_000;

/**
 * "Hanoi added", with a way to take it back, at the bottom of the screen that shows after adding.
 * It leaves by itself, but not while a screen reader is on.
 */
export function AddedNote({
  tripId,
  onUndone,
  lift = 0,
}: {
  tripId: string;
  /** Reads the screen again once the thing is gone. */
  onUndone: () => void;
  /** Room to leave under it, such as for a floating button. */
  lift?: number;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const added = useSyncExternalStore(onAdded, lastAdded);
  const [outcome, setOutcome] = useState<{ of: Added; text: string; done: boolean } | undefined>();
  const [busy, setBusy] = useState(false);
  const [reader, setReader] = useState(false);
  // The trip page stays mounted under the itinerary. Only the one on top says it.
  const [focused, setFocused] = useState(false);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setReader, () => undefined);
  }, []);

  if (!focused || !added || added.tripId !== tripId || Date.now() - added.at > STALE_MS) {
    return null;
  }
  const result = outcome?.of === added ? outcome : undefined;

  async function undo(what: Added) {
    setBusy(true);
    try {
      const gone = await what.undo();
      setOutcome({ of: what, text: gone ? what.undone : t("added.changed"), done: true });
      onUndone();
    } catch (e) {
      const offline = e instanceof NetworkError;
      setOutcome({
        of: what,
        text: t(offline ? "added.offline" : "added.failed"),
        done: false,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 20, right: 20, bottom: insets.bottom + 16 + lift }}
    >
      <Toast
        message={result?.text ?? added.message}
        {...(result?.done
          ? null
          : { action: { label: t("added.undo"), busy, onPress: () => void undo(added) } })}
        // A failed undo waits for the person: it is the only place that says so.
        durationMs={reader || busy || result?.done === false ? 0 : SHOWN_MS}
        onDismiss={dismissAdded}
        dismissLabel={t("added.dismiss")}
        dismissIcon={<Icon name="close" size={18} color={colors.white} />}
      />
    </View>
  );
}
