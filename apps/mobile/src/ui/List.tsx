import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { useTheme } from "@/theme";

import { Icon, type IconName } from "./icons";
import { Text } from "./Text";
import { useLargeText } from "./useLargeText";

/** One card of rows with thin lines between them. Use it in place of a stack of buttons. */
export function ListGroup({ title, children }: { title?: string; children: ReactNode }) {
  const { colors, radius } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  if (rows.length === 0) return null;
  return (
    <View style={{ gap: 8 }}>
      {title ? (
        <Text variant="caption" heading style={{ paddingHorizontal: 4 }}>
          {title}
        </Text>
      ) : null}
      <View
        style={{
          borderRadius: radius.card,
          backgroundColor: colors.white,
          paddingVertical: 4,
          overflow: "hidden",
        }}
      >
        {rows.map((row, i) => (
          <Fragment key={row.key}>
            {i > 0 ? (
              <View style={{ height: 1, marginLeft: 16, backgroundColor: colors.line }} />
            ) : null}
            {row}
          </Fragment>
        ))}
      </View>
    </View>
  );
}

export interface ListRowProps {
  label: string;
  icon: IconName;
  /** The colour behind the icon. */
  tint?: string;
  /** Stands in for the icon, such as a small photo. */
  start?: ReactNode;
  /** What is set now, under the label. Screen readers hear it too. */
  detail?: string | undefined;
  accessibilityLabel?: string;
  selected?: boolean;
  loading?: boolean;
  disabled?: boolean;
  /** Without it the row only informs. */
  onPress?: () => void;
  /** Makes the row a switch that is on or off. */
  on?: boolean;
  /** Replaces the arrow at the end. */
  end?: ReactNode;
}

/** A row in a ListGroup: a tinted icon, words, and an arrow when it can be pressed. */
export function ListRow({
  label,
  icon,
  tint,
  start,
  detail,
  accessibilityLabel,
  selected,
  loading = false,
  disabled = false,
  onPress,
  on,
  end,
}: ListRowProps) {
  const { colors, hitArea } = useTheme();
  const large = useLargeText();
  const trailing = loading ? (
    <ActivityIndicator color={colors.indigo} />
  ) : (
    (end ??
    (on !== undefined ? (
      <Toggle on={on} />
    ) : onPress ? (
      <Icon
        name={selected ? "check" : "forward"}
        size={18}
        color={selected ? colors.indigo : colors.muted}
      />
    ) : null))
  );
  const content = (
    <>
      {start ?? (
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 13,
            backgroundColor: tint ?? colors.matcha,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name={icon} size={20} color={tint === colors.indigo ? colors.white : colors.ink} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{label}</Text>
        {detail ? <Text variant="caption">{detail}</Text> : null}
        {large && (loading || selected || on !== undefined || end) ? (
          <View style={{ alignItems: "flex-start", paddingTop: 6 }}>{trailing}</View>
        ) : null}
      </View>
      {large ? null : trailing}
    </>
  );
  const row = {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: hitArea.min + 12,
    paddingVertical: 8,
    paddingHorizontal: 14,
  } as const;
  if (!onPress) return <View style={row}>{content}</View>;
  return (
    <Pressable
      accessibilityRole={on === undefined ? "button" : "switch"}
      accessibilityLabel={accessibilityLabel ?? [label, detail].filter(Boolean).join(", ")}
      accessibilityState={{ disabled: disabled || loading, busy: loading, selected, checked: on }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        row,
        { backgroundColor: pressed ? colors.washi : "transparent", opacity: disabled ? 0.5 : 1 },
      ]}
    >
      {content}
    </Pressable>
  );
}

function Toggle({ on }: { on: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: 46,
        height: 28,
        borderRadius: 14,
        padding: 3,
        alignItems: on ? "flex-end" : "flex-start",
        backgroundColor: on ? colors.indigo : colors.chipOff,
      }}
    >
      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: colors.white }} />
    </View>
  );
}
