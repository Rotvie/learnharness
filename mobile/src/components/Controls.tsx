import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { ChevronLeft, type LucideIcon } from "lucide-react-native";
import { router } from "expo-router";
import { colors, fonts, ui } from "../theme";

export function IconButton({
  icon: Icon,
  label,
  onPress,
  disabled,
  active,
  testID,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      hitSlop={5}
      style={({ pressed }) => [
        styles.icon,
        active && styles.iconActive,
        { opacity: disabled ? 0.3 : pressed ? 0.5 : 1 },
      ]}
    >
      <Icon
        size={22}
        strokeWidth={1.6}
        color={active ? colors.onAccent : colors.text}
      />
    </Pressable>
  );
}
export function Button({
  children,
  onPress,
  disabled,
  busy,
  secondary,
  testID,
  style,
}: {
  children: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  secondary?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy }}
      testID={testID}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondary,
        disabled && !busy && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={secondary ? colors.text : colors.onAccent} />
      ) : (
        <Text
          numberOfLines={2}
          style={[
            styles.buttonText,
            secondary && { color: colors.text },
            disabled && { color: colors.faint },
          ]}
        >
          {children}
        </Text>
      )}
    </Pressable>
  );
}
export function Header({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={styles.header}>
      <IconButton
        icon={ChevronLeft}
        label="Back"
        testID="back-button"
        onPress={() =>
          router.canGoBack() ? router.back() : router.replace("/")
        }
      />
      <Text numberOfLines={1} style={styles.headerTitle}>
        {title}
      </Text>
      <View style={{ minWidth: 44 }}>{right}</View>
    </View>
  );
}
export function Notice({
  children,
  error,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <View accessibilityRole="text" style={styles.notice}>
      <Text
        style={[
          ui.label,
          { fontSize: 13, color: error ? colors.error : colors.muted },
        ]}
      >
        {children}
      </Text>
    </View>
  );
}
const styles = StyleSheet.create({
  icon: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
  },
  iconActive: { backgroundColor: colors.accent },
  button: {
    minHeight: 50,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 18,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.accent,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  secondary: { backgroundColor: "transparent", borderColor: colors.border },
  disabled: { backgroundColor: colors.surface, borderColor: colors.surface },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  buttonText: {
    fontFamily: fonts.bold,
    fontSize: 16,
    lineHeight: 21,
    color: colors.onAccent,
    textAlign: "center",
  },
  headerTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: fonts.bold,
    fontSize: 16,
    lineHeight: 21,
    color: colors.text,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  notice: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: colors.surface,
  },
});
