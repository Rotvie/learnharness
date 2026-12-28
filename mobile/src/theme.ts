import { StyleSheet } from "react-native";

/** The desktop's Lab Dark theme (src/core/themes.ts), so both apps match. */
export const colors = {
  background: "#101013",
  surface: "#18181c",
  border: "#2c2c33",
  text: "#ededf0",
  muted: "#9a9ba5",
  faint: "#7f808b", // placeholders: 4.5:1 on the surface
  accent: "#7fb0f5",
  tint: "#222a37", // the accent at 16% over the background: selected things
  onAccent: "#101013",
  success: "#5cc48a",
  error: "#f0716a",
};
/** Drawings: two hues told apart with any colour vision on this background. */
export const plot = { main: "#bb923a", second: "#5b93d6", axis: "#383838" };
/** Widest content column, for iPad and landscape. */
export const MAX_COLUMN = 880;
/** From this window width, an iPad on its side, the sessions stay in view. */
export const SPLIT_WIDTH = 1000;
export const SIDEBAR_WIDTH = 320;

export const fonts = {
  mono: "JetBrainsMono_400Regular", // code only
  title: "Chivo_600SemiBold",
  prose: "Chivo_400Regular",
  italic: "Chivo_400Regular_Italic",
  bold: "Chivo_600SemiBold",
};
export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: {
    color: colors.text,
    fontFamily: fonts.title,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.9,
  },
  /** The quiet line that names what follows. */
  subtitle: {
    color: colors.muted,
    fontFamily: fonts.prose,
    fontSize: 14,
    lineHeight: 19,
  },
  label: {
    color: colors.text,
    fontFamily: fonts.prose,
    fontSize: 15,
    lineHeight: 21,
  },
  prose: {
    color: colors.text,
    fontFamily: fonts.prose,
    fontSize: 17,
    lineHeight: 26,
  },
  muted: { color: colors.muted },
  panel: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 18,
  },
  input: {
    color: colors.text,
    fontFamily: fonts.prose,
    fontSize: 17,
    lineHeight: 24,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 14,
    backgroundColor: colors.surface,
  },
});
