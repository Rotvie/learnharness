import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { useConnection } from "../state/Connection";
import { colors, ui } from "../theme";
export function ConnectionBanner() {
  const { computer, status, reconnect, demo, leaveDemo } = useConnection();
  if (demo)
    return (
      <View
        style={{
          paddingLeft: 22,
          paddingRight: 12,
          paddingVertical: 8,
          backgroundColor: colors.surface,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text
            testID="demo-mode-banner"
            style={[ui.label, { fontSize: 13, color: colors.accent }]}
          >
            Demo · scripted examples
          </Text>
          <Text
            style={[
              ui.prose,
              {
                fontSize: 14,
                lineHeight: 19,
                color: colors.muted,
                marginTop: 3,
              },
            ]}
          >
            Local preview · no AI calls
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Leave demo mode"
          testID="exit-demo-banner"
          onPress={() => {
            leaveDemo();
            router.replace("/");
          }}
          style={{
            minHeight: 44,
            paddingHorizontal: 10,
            justifyContent: "center",
          }}
        >
          <Text style={[ui.label, { fontSize: 13 }]}>Exit demo</Text>
        </Pressable>
      </View>
    );
  if (status === "connected") return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        computer ? "Reconnect computer" : "Connect a computer"
      }
      onPress={() =>
        computer ? void reconnect().catch(() => {}) : router.push("/settings")
      }
      style={{
        paddingHorizontal: 22,
        paddingVertical: 13,
        backgroundColor: colors.surface,
      }}
    >
      <View style={ui.row}>
        <View
          style={{
            width: 5,
            height: 5,
            borderRadius: 3,
            backgroundColor: colors.accent,
          }}
        />
        <Text
          style={[ui.label, { flex: 1, fontSize: 13, color: colors.muted }]}
        >
          {status === "connecting"
            ? "Connecting to your computer…"
            : computer
              ? "Computer offline · tap to reconnect"
              : "Connect your computer to get started"}
        </Text>
      </View>
    </Pressable>
  );
}
