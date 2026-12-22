import { useEffect, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useTheme } from "@/theme";

import { IconButton } from "./IconButton";
import { Text } from "./Text";
import { useLargeText } from "./useLargeText";

export interface ToastProps {
  message: string;
  tone?: "info" | "success";
  onDismiss: () => void;
  /** Screen reader label for the dismiss button. */
  dismissLabel: string;
  dismissIcon: ReactNode;
  /** One thing to do about it, such as undo. */
  action?: { label: string; onPress: () => void; busy?: boolean };
  /** Milliseconds before it dismisses itself. Pass 0 to keep it until dismissed. Default 5000. */
  durationMs?: number;
}

/**
 * A short message. It is announced politely when it appears, stays long enough to read
 * (5 seconds by default) and always has a dismiss button, so it never traps anyone.
 */
export function Toast({
  message,
  tone = "info",
  onDismiss,
  dismissLabel,
  dismissIcon,
  action,
  durationMs = 5000,
}: ToastProps) {
  const theme = useTheme();
  const large = useLargeText();

  useEffect(() => {
    if (durationMs <= 0) return;
    const id = setTimeout(onDismiss, durationMs);
    return () => clearTimeout(id);
  }, [durationMs, onDismiss, message]);

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingLeft: 16,
        paddingRight: 4,
        paddingVertical: 4,
        borderRadius: theme.radius.button,
        backgroundColor: tone === "success" ? theme.colors.matcha : theme.colors.night,
      }}
    >
      <View
        style={{
          flex: 1,
          flexDirection: large ? "column" : "row",
          alignItems: large ? "flex-start" : "center",
          columnGap: 12,
        }}
      >
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={large ? { paddingTop: 10 } : { flex: 1, paddingVertical: 8 }}
          color={tone === "success" ? "ink" : "white"}
        >
          {message}
        </Text>
        {action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action.label}
            accessibilityState={{ busy: action.busy ?? false, disabled: action.busy ?? false }}
            disabled={action.busy}
            onPress={action.onPress}
            style={{
              minHeight: theme.hitArea.min,
              minWidth: theme.hitArea.min,
              justifyContent: "center",
              opacity: action.busy ? 0.5 : 1,
            }}
          >
            <Text variant="bodyStrong" color={tone === "success" ? "link" : "goldBright"}>
              {action.label}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <IconButton accessibilityLabel={dismissLabel} onPress={onDismiss}>
        {dismissIcon}
      </IconButton>
    </View>
  );
}
