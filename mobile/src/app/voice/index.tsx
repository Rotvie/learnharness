import { useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Button, Header, Notice } from "../../components/Controls";
import { ConnectionBanner } from "../../components/ConnectionBanner";
import { useConnection } from "../../state/Connection";
import { usePolling } from "../../state/usePolling";
import type { SessionSummary } from "../../lib/contracts";
import { clock, type VoiceList } from "../../lib/voice";
import { colors, fonts, ui } from "../../theme";

const RECENT = 5;

/** Choose what to talk about, or reopen an earlier conversation. */
export default function VoiceScreen() {
  const params = useLocalSearchParams<{ chatId?: string }>();
  const { status, demo } = useConnection();
  const voice = usePolling<VoiceList>("/api/mobile/voice");
  const { data: chats } = usePolling<{ chats: SessionSummary[] }>(
    "/api/mobile/chats",
  );
  const [topic, setTopic] = useState("");
  const [picked, setPicked] = useState<string | null>(params.chatId ?? null);
  const teaching = (chats?.chats ?? []).filter((c) => c.kind === "teach");
  const recent = teaching.slice(0, RECENT);
  const extra = teaching.find((c) => c.id === picked);
  if (extra && !recent.includes(extra)) recent.unshift(extra);
  const available = voice.data?.available;
  const ready =
    status === "connected" && !demo && available && (!!topic.trim() || !!extra);
  const start = () =>
    router.push({
      pathname: "/voice/live",
      params: {
        ...(topic.trim() ? { topic: topic.trim() } : {}),
        ...(extra ? { chatId: extra.id } : {}),
      },
    });
  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <Header title="Voice" />
        <ConnectionBanner />
        {demo && (
          <Notice>Voice needs your own computer. Leave demo mode first.</Notice>
        )}
        {available === false && (
          <Notice>
            Add your ElevenLabs key on the computer, in Settings → Providers, to
            talk with a tutor.
          </Notice>
        )}
        {voice.error && <Notice error>{voice.error}</Notice>}
        <FlatList
          data={voice.data?.sessions ?? []}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
          ListHeaderComponent={
            <View>
              <Text accessibilityRole="header" style={ui.title}>
                {"Talk it\nthrough."}
              </Text>
              <Text style={[ui.prose, styles.lead]}>
                One idea at a time, out loud. Written exercises stay on paper.
              </Text>
              <TextInput
                testID="voice-topic"
                accessibilityLabel="What do you want to understand?"
                value={topic}
                onChangeText={setTopic}
                maxLength={200}
                placeholder="What do you want to understand?"
                placeholderTextColor={colors.faint}
                style={ui.input}
                returnKeyType="done"
              />
              {recent.length > 0 && (
                <>
                  <Text style={[ui.subtitle, styles.section]}>
                    START FROM A SESSION
                  </Text>
                  <View style={styles.chips}>
                    {recent.map((chat) => {
                      const selected = chat.id === picked;
                      return (
                        <Pressable
                          key={chat.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => setPicked(selected ? null : chat.id)}
                          style={[styles.chip, selected && styles.chipSelected]}
                        >
                          <Text
                            numberOfLines={1}
                            style={[
                              ui.mono,
                              { fontSize: 12 },
                              selected && { color: colors.background },
                            ]}
                          >
                            {chat.title || "Untitled session"}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  {extra && (
                    <Text style={[ui.prose, styles.hint]}>
                      The tutor will see your recent mistakes in this session.
                    </Text>
                  )}
                </>
              )}
              <Button
                testID="voice-start"
                disabled={!ready}
                onPress={start}
                style={{ marginTop: 28 }}
              >
                Start talking
              </Button>
              {!!voice.data?.sessions.length && (
                <Text style={[ui.subtitle, styles.section]}>
                  EARLIER CONVERSATIONS
                </Text>
              )}
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/voice/${item.id}`)}
              style={({ pressed }) => [
                styles.row,
                { opacity: pressed ? 0.5 : 1 },
              ]}
            >
              <View style={{ flex: 1, gap: 5 }}>
                <Text numberOfLines={2} style={styles.rowTitle}>
                  {item.topic}
                </Text>
                <Text style={[ui.mono, styles.meta]}>
                  {new Date(item.startedAt).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                  })}
                  {item.seconds ? ` · ${clock(item.seconds)}` : ""}
                </Text>
              </View>
              <ChevronRight size={18} color={colors.faint} />
            </Pressable>
          )}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 26, paddingBottom: 50 },
  lead: { color: colors.muted, marginTop: 14, marginBottom: 26 },
  section: { marginTop: 32, marginBottom: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 42,
    maxWidth: "100%",
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipSelected: { backgroundColor: colors.text, borderColor: colors.text },
  hint: { color: colors.muted, fontSize: 15, lineHeight: 21, marginTop: 12 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingVertical: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  rowTitle: {
    fontFamily: fonts.prose,
    fontSize: 19,
    lineHeight: 24,
    color: colors.text,
  },
  meta: { fontSize: 10, lineHeight: 16, color: colors.muted },
});
