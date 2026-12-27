import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { JetBrainsMono_400Regular } from "@expo-google-fonts/jetbrains-mono/400Regular";
import { SourceSans3_400Regular } from "@expo-google-fonts/source-sans-3/400Regular";
import { SourceSans3_600SemiBold } from "@expo-google-fonts/source-sans-3/600SemiBold";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { renderTex } from "../lib/math";
import { ConnectionProvider } from "../state/Connection";
import { colors, MAX_COLUMN } from "../theme";

export default function RootLayout() {
  // Load MathJax's TeX tables before the first session opens.
  useEffect(() => {
    const id = setTimeout(() => renderTex("x^2", false), 300);
    return () => clearTimeout(id);
  }, []);
  const [fontsLoaded, fontError] = useFonts({
    JetBrainsMono_400Regular,
    SourceSans3_400Regular,
    SourceSans3_600SemiBold,
    CMUSerif: require("../../assets/fonts/cmunbx.ttf"),
  });
  if (!fontsLoaded && !fontError)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.background,
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color={colors.text} />
      </View>
    );
  return (
    <SafeAreaProvider>
      <ConnectionProvider>
        <StatusBar style="light" />
        {/* iPad: one centred reading column, as wide as a comfortable page. */}
        <View
          style={{
            flex: 1,
            backgroundColor: colors.background,
            alignItems: "center",
          }}
        >
          <View style={{ flex: 1, width: "100%", maxWidth: MAX_COLUMN }}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.background },
                animation: "slide_from_right",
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
      </ConnectionProvider>
    </SafeAreaProvider>
  );
}
