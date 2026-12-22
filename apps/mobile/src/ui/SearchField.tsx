import { TextInput, View, type TextInputProps } from "react-native";

import { useTheme } from "@/theme";

import { Icon } from "./icons";

export interface SearchFieldProps extends Pick<
  TextInputProps,
  "value" | "onChangeText" | "placeholder" | "autoFocus" | "maxLength"
> {
  /** The screen reader label: there is no visible one. */
  label: string;
}

/** A round search box with a magnifying glass. */
export function SearchField({ label, ...rest }: SearchFieldProps) {
  const { colors, radius, hitArea } = useTheme();
  return (
    <View style={{ justifyContent: "center" }}>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        returnKeyType="search"
        autoCorrect={false}
        style={{
          minHeight: hitArea.min,
          paddingLeft: 46,
          paddingRight: 16,
          borderRadius: radius.pill,
          borderWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.surface,
          color: colors.ink,
          fontSize: 16,
        }}
        {...rest}
      />
      <View pointerEvents="none" style={{ position: "absolute", left: 16 }}>
        <Icon name="search" size={20} color={colors.muted} />
      </View>
    </View>
  );
}
