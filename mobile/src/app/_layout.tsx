import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { JetBrainsMono_400Regular } from "@expo-google-fonts/jetbrains-mono/400Regular";
import { Chivo_400Regular } from "@expo-google-fonts/chivo/400Regular";
import { Chivo_400Regular_Italic } from "@expo-google-fonts/chivo/400Regular_Italic";
import { Chivo_600SemiBold } from "@expo-google-fonts/chivo/600SemiBold";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SessionList } from "../components/SessionList";
import { renderTex } from "../lib/math";
import { ConnectionProvider } from "../state/Connection";
import { useSplit } from "../state/useSplit";
import { colors, MAX_COLUMN, SIDEBAR_WIDTH } from "../theme";

export default function RootLayout() {
  // Load MathJax's TeX tables before the first session opens.
  useEffect(() => {
    const id = setTimeout(() => renderTex("x^2", false), 300);
    return () => clearTimeout(id);
  }, []);
  const [fontsLoaded, fontError] = useFonts({
    JetBrainsMono_400Regular,
    Chivo_400Regular,
    Chivo_400Regular_Italic,
    Chivo_600SemiBold,
  });
  if (!fontsLoaded && !fontError)
    return (
      <View style={[styles.window, { justifyContent: "center" }]}>
        <ActivityIndicator color={colors.text} />
      </View>
    );
  return (
    <SafeAreaProvider>
      <ConnectionProvider>
        <StatusBar style="light" />
        <Pages />
      </ConnectionProvider>
    </SafeAreaProvider>
  );
}

function Pages() {
  const split = useSplit();
  return (
    <View style={[styles.window, { flexDirection: "row" }]}>
      {split && (
        <SafeAreaView
          key="sidebar"
          style={styles.sidebar}
          edges={["top", "left"]}
        >
          <SessionList sidebar />
        </SafeAreaView>
      )}
      {/* Keyed, so turning the iPad keeps the open page and its draft. */}
      <View key="page" style={{ flex: 1, alignItems: "center" }}>
        {/* iPad: one centred reading column, as wide as a comfortable page. */}
        <View style={{ flex: 1, width: "100%", maxWidth: MAX_COLUMN }}>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.background },
              // Beside the list a page changes in place; alone, it is pushed.
              animation: split ? "fade" : "default",
            }}
          >
            <Stack.Screen name="index" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="new" />
            <Stack.Screen name="session/[id]" />
            <Stack.Screen name="pair" />
            <Stack.Screen name="voice/index" />
            {/* A swipe back must not hang up by accident. */}
            <Stack.Screen
              name="voice/live"
              options={{ gestureEnabled: false }}
            />
            <Stack.Screen name="voice/[id]" />
          </Stack>
        </View>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  window: { flex: 1, backgroundColor: colors.background },
  sidebar: {
    width: SIDEBAR_WIDTH,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
