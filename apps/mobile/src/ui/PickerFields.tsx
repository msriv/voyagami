import type { ReactNode } from "react";
import { Keyboard, Pressable, View } from "react-native";

import { useTheme } from "@/theme";

import { Button } from "./Button";
import { Icon, type IconName } from "./icons";
import { RiseIn } from "./motion";
import { Text } from "./Text";
import { useLargeText } from "./useLargeText";
import { Wheel } from "./Wheel";

export interface PickerField {
  key: string;
  label: string;
  icon: IconName;
  /** What is set, in words. */
  value?: string | undefined;
  /** Shown when nothing is set, such as "Any time". */
  empty?: string;
  /** The wheels that set it, side by side. */
  picker: ReactNode;
  /** Sets a first value, when the field opens with none. */
  onStart?: () => void;
  /** Takes the value off again. */
  onClear?: () => void;
  clearLabel?: string;
}

export interface PickerFieldsProps {
  fields: PickerField[];
  /** The key of the field that is open. */
  open: string | undefined;
  onOpen: (key: string | undefined) => void;
}

/** Facts to pick, not type: a card with two fields to a row. Pressing one opens its wheels underneath. */
export function PickerFields({ fields, open, onOpen }: PickerFieldsProps) {
  const { colors } = useTheme();
  const large = useLargeText();
  const active = fields.find((f) => f.key === open);
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 6 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {fields.map((f) => {
          const selected = f.key === open;
          return (
            <Pressable
              key={f.key}
              accessibilityRole="button"
              accessibilityLabel={`${f.label}: ${f.value ?? f.empty ?? ""}`}
              accessibilityState={{ expanded: selected }}
              onPress={() => {
                Keyboard.dismiss();
                if (!selected && f.value === undefined) f.onStart?.();
                onOpen(selected ? undefined : f.key);
              }}
              style={{
                flexGrow: 1,
                flexBasis: large ? "100%" : "44%",
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                minHeight: 60,
                padding: 10,
                borderRadius: 16,
                backgroundColor: selected ? colors.washi : "transparent",
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 12,
                  backgroundColor: selected ? colors.gold : colors.matcha,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon name={f.icon} size={18} color={colors.ink} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="caption">{f.label}</Text>
                <Text
                  variant={f.value === undefined ? "body" : "bodyStrong"}
                  color={f.value === undefined ? "muted" : "ink"}
                  numberOfLines={large ? 2 : 1}
                >
                  {f.value ?? f.empty}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {active ? (
        <RiseIn key={active.key} style={{ padding: 10, gap: 6 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>{active.picker}</View>
          {active.onClear && active.clearLabel && active.value !== undefined ? (
            <Button
              label={active.clearLabel}
              variant="ghost"
              style={{ alignSelf: "center" }}
              onPress={() => {
                active.onClear?.();
                onOpen(undefined);
              }}
            />
          ) : null}
        </RiseIn>
      ) : null}
    </View>
  );
}

/** A field that takes one of a few named options. */
export function choiceField<K extends string>(o: {
  key: string;
  label: string;
  icon: IconName;
  options: { key: K; label: string }[];
  value: K | undefined;
  onChange: (value: K) => void;
  empty?: string;
  onClear?: () => void;
}): PickerField {
  const index = o.options.findIndex((x) => x.key === o.value);
  const choose = (i: number) => {
    const next = o.options[i];
    if (next) o.onChange(next.key);
  };
  return {
    key: o.key,
    label: o.label,
    icon: o.icon,
    value: o.options[index]?.label,
    onStart: () => choose(0),
    ...(o.empty ? { empty: o.empty, clearLabel: o.empty } : null),
    ...(o.onClear ? { onClear: o.onClear } : null),
    picker: (
      <Wheel
        label={o.label}
        options={o.options.map((x) => x.label)}
        index={Math.max(0, index)}
        onChange={choose}
      />
    ),
  };
}
