import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Header, Notice } from "../../components/Controls";
import { ConnectionBanner } from "../../components/ConnectionBanner";
import { useConnection } from "../../state/Connection";
import { usePolling } from "../../state/usePolling";
import type { SessionSummary } from "../../lib/contracts";
import {
  LANGUAGES,
  readLanguage,
  type VoiceLanguage,
  type VoiceList,
} from "../../lib/voice";
import { colors, ui } from "../../theme";

const RECENT = 5;
const LANGUAGE_KEY = "voice-language";

/** Choose what to talk about. Earlier conversations are in the session list. */
export default function VoiceScreen() {
  const params = useLocalSearchParams<{ chatId?: string }>();
  const { status, demo } = useConnection();
  const voice = usePolling<VoiceList>("/api/mobile/voice");
  const { data: chats } = usePolling<{ chats: SessionSummary[] }>(
    "/api/mobile/chats",
  );
  const [topic, setTopic] = useState("");
  const [picked, setPicked] = useState<string | null>(params.chatId ?? null);
  /** The last choice. Nothing starts before it is known. */
  const [language, setLanguage] = useState<VoiceLanguage | null>(null);
  useEffect(() => {
    AsyncStorage.getItem(LANGUAGE_KEY)
      .catch(() => null)
      .then((saved) => setLanguage((now) => now ?? readLanguage(saved)));
  }, []);
  const choose = (next: VoiceLanguage) => {
    setLanguage(next);
    AsyncStorage.setItem(LANGUAGE_KEY, next).catch(() => {});
  };
  const teaching = (chats?.chats ?? []).filter((c) => c.kind === "teach");
  const recent = teaching.slice(0, RECENT);
  const extra = teaching.find((c) => c.id === picked);
  if (extra && !recent.includes(extra)) recent.unshift(extra);
  const available = voice.data?.available;
  const ready =
    status === "connected" &&
    !demo &&
    available &&
    !!language &&
    (!!topic.trim() || !!extra);
  const start = () =>
    router.push({
      pathname: "/voice/live",
      params: {
        ...(topic.trim() ? { topic: topic.trim() } : {}),
        ...(extra ? { chatId: extra.id } : {}),
        ...(language ? { language } : {}),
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
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          <Text accessibilityRole="header" style={ui.title}>
            Talk it through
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
                Start from a session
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
                          ui.label,
                          { fontSize: 13 },
                          selected && { color: colors.accent },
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
          <Text style={[ui.subtitle, styles.section]}>Tutor speaks</Text>
          <View accessibilityRole="radiogroup" style={styles.chips}>
            {LANGUAGES.map(({ id, name }) => {
              const selected = id === language;
              return (
                <Pressable
                  key={id}
                  testID={`voice-language-${id}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => choose(id)}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text
                    style={[
                      ui.label,
                      { fontSize: 13 },
                      selected && { color: colors.accent },
                    ]}
                  >
                    {name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Button
            testID="voice-start"
            disabled={!ready}
            onPress={start}
            style={{ marginTop: 28 }}
          >
            Start talking
          </Button>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 26, paddingBottom: 50 },
  lead: { color: colors.muted, marginTop: 14, marginBottom: 26 },
  section: { marginTop: 32, marginBottom: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 42,
    maxWidth: "100%",
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: 21,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipSelected: { backgroundColor: colors.tint, borderColor: colors.accent },
  hint: { color: colors.muted, fontSize: 15, lineHeight: 21, marginTop: 12 },
});
