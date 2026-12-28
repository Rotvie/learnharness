import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { BookOpen, PencilLine } from "lucide-react-native";
import { Header, Notice, Button } from "../components/Controls";
import { Composer } from "../components/Composer";
import { ConnectionBanner } from "../components/ConnectionBanner";
import { useConnection } from "../state/Connection";
import { useDraft } from "../state/useDraft";
import type { ChatKind } from "../lib/contracts";
import { colors, fonts, ui } from "../theme";

export default function NewSessionScreen() {
  const [kind, setKind] = useState<ChatKind>("teach");
  const { scope, demo, status, request } = useConnection();
  const draft = useDraft(`${scope}.new.${kind}`, !demo);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; kind: ChatKind } | null>(
    null,
  );
  const send = async () => {
    if (!draft.text.trim() || sending || status !== "connected") return;
    const text = draft.text;
    setSending(true);
    setError(null);
    try {
      const chat =
        created?.kind === kind
          ? created
          : await request<{ id: string }>("POST", "/api/mobile/chats", {
              kind,
              title: text.slice(0, 1000),
            });
      setCreated({ id: chat.id, kind });
      await request("POST", `/api/mobile/chats/${chat.id}`, {
        type: "text",
        text,
      });
      draft.clearSent(text);
      router.replace(`/session/${chat.id}`);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not start your session. Your draft is saved.",
      );
    } finally {
      setSending(false);
    }
  };
  if (demo)
    return (
      <SafeAreaView
        style={ui.screen}
        edges={["top", "bottom", "left", "right"]}
      >
        <Header title="Example sessions" />
        <ConnectionBanner />
        <View style={styles.content}>
          <Text style={ui.title}>Example sessions</Text>
          <Text style={[ui.prose, { color: colors.muted, marginVertical: 22 }]}>
            These five prepared conversations let you try the real mobile
            interface. Choose a lesson, quiz, practice problem or free-recall
            question from Sessions. Leave demo mode when you want to start your
            own conversation with your computer.
          </Text>
          <Button
            testID="browse-examples-button"
            onPress={() => router.replace("/")}
          >
            Browse examples
          </Button>
        </View>
      </SafeAreaView>
    );
  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <Header title="New session" />
        <ConnectionBanner />
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          <Text
            accessibilityRole="header"
            style={[ui.title, { marginBottom: 24 }]}
          >
            What would you like to learn?
          </Text>
          {(
            [
              [
                "teach",
                "Teaching",
                "Build understanding, one idea at a time.",
                BookOpen,
              ],
              [
                "practice",
                "Practice",
                "Put what you know to work.",
                PencilLine,
              ],
            ] as const
          ).map(([value, title, detail, Icon]) => (
            <Pressable
              key={value}
              disabled={sending}
              testID={`new-kind-${value}`}
              accessibilityRole="button"
              accessibilityState={{ selected: kind === value }}
              onPress={() => setKind(value)}
              style={[
                styles.choice,
                kind === value && {
                  borderColor: colors.accent,
                  backgroundColor: colors.tint,
                },
              ]}
            >
              <Icon
                size={23}
                strokeWidth={1.4}
                color={kind === value ? colors.accent : colors.muted}
              />
              <View style={{ flex: 1, gap: 3 }}>
                <Text
                  style={[ui.label, { fontFamily: fonts.bold, fontSize: 17 }]}
                >
                  {title}
                </Text>
                <Text style={[ui.label, ui.muted]}>{detail}</Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
        {error && (
          <>
            <Notice error>{error}</Notice>
            {created && (
              <Button
                secondary
                onPress={() => router.replace(`/session/${created.id}`)}
                style={{ marginHorizontal: 18, marginTop: 8 }}
              >
                Open created session
              </Button>
            )}
          </>
        )}
        <Composer
          value={draft.text}
          onChange={draft.change}
          onSend={() => void send()}
          busy={sending}
          disabled={status !== "connected" || !draft.ready}
          placeholder={
            kind === "practice"
              ? "What would you like to practice?"
              : "I want to understand…"
          }
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 20,
    paddingTop: 34,
    paddingBottom: 28,
  },
  choice: {
    flexDirection: "row",
    gap: 15,
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
});
