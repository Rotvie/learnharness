import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Trash2 } from "lucide-react-native";
import { Button, Header, IconButton, Notice } from "../../components/Controls";
import { ConnectionBanner } from "../../components/ConnectionBanner";
import { VoiceBoardView } from "../../components/VoiceBoardView";
import { useConnection } from "../../state/Connection";
import { useDeleteSession } from "../../state/useDeleteSession";
import { usePolling } from "../../state/usePolling";
import { dayLabel } from "../../lib/session-state";
import { clock, followUp, shownIn, type VoiceSession } from "../../lib/voice";
import { colors, ui } from "../../theme";

/** What the learner explained, what is still open, and the whole conversation. */
export default function VoiceRecapScreen() {
  const { id, conversationId } = useLocalSearchParams<{
    id: string;
    conversationId?: string;
  }>();
  const { request, status } = useConnection();
  const path = `/api/mobile/voice/${encodeURIComponent(id)}`;
  const { data, error, refresh } = usePolling<VoiceSession>(path);
  const deleteSession = useDeleteSession();
  const reported = useRef(false);
  /** Counts the failed reports: each one tries again. */
  const [failed, setFailed] = useState(0);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  /** Two quick taps must not open two calls. */
  const calling = useRef(false);
  useFocusEffect(
    useCallback(() => {
      calling.current = false;
    }, []),
  );
  const keepTalking = () => {
    if (!data || calling.current) return;
    calling.current = true;
    router.push({
      pathname: "/voice/live",
      params: {
        fromId: data.id,
        topic: data.topic,
        language: data.language ?? "es",
      },
    });
  };

  // Arriving from a call: report its end, again after any lost connection.
  useEffect(() => {
    if (!conversationId || reported.current || status !== "connected") return;
    reported.current = true;
    let retry: ReturnType<typeof setTimeout>;
    let stopped = false;
    const boards = shownIn.get(id);
    request("POST", path, {
      conversationId,
      ended: true,
      ...(boards ? { boards } : {}),
    })
      .then(() => {
        shownIn.delete(id);
        return refresh();
      })
      .catch(() => {
        reported.current = false;
        if (!stopped) retry = setTimeout(() => setFailed(failed + 1), 5000);
      });
    return () => {
      stopped = true;
      clearTimeout(retry);
    };
  }, [id, conversationId, status, request, path, refresh, failed]);

  const send = async () => {
    if (!data?.chatId) return;
    setSending(true);
    setSendError(null);
    try {
      await request("POST", `/api/mobile/chats/${data.chatId}`, {
        type: "text",
        text: followUp(data.topic, data.unclear, data.language),
      });
      setSent(true);
      router.push(`/session/${data.chatId}`);
    } catch (e) {
      setSendError(
        e instanceof Error
          ? `${e.message} If that session has an open question, answer it first.`
          : "Could not send.",
      );
    } finally {
      setSending(false);
    }
  };
  const done = data?.status === "done";
  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom", "left", "right"]}>
      <Header
        title="Voice"
        right={
          data && (data.status === "done" || data.status === "lost") ? (
            <IconButton
              icon={Trash2}
              label="Delete conversation"
              testID="voice-delete"
              disabled={status !== "connected"}
              onPress={() =>
                deleteSession({ id, title: data.topic, kind: "voice" }, () =>
                  router.canGoBack() ? router.back() : router.replace("/"),
                )
              }
            />
          ) : undefined
        }
      />
      <ConnectionBanner />
      {error && <Notice error>{error}</Notice>}
      <ScrollView contentContainerStyle={styles.content}>
        {data ? (
          <>
            <Text
              accessibilityRole="header"
              style={[ui.title, { marginBottom: 6 }]}
            >
              {data.topic}
            </Text>
            <Text style={ui.subtitle}>
              {dayLabel(new Date(data.startedAt))}
              {data.seconds ? ` · ${clock(data.seconds)}` : ""}
            </Text>
          </>
        ) : (
          !error && <ActivityIndicator color={colors.muted} />
        )}
        {data && !done && data.status !== "lost" && (
          <View style={[ui.row, { marginTop: 34 }]}>
            <ActivityIndicator size="small" color={colors.muted} />
            <Text style={[ui.prose, ui.muted]}>Preparing your recap…</Text>
          </View>
        )}
        {data?.status === "lost" && (
          <Text style={[ui.prose, ui.muted, { marginTop: 34 }]}>
            This conversation is no longer available on ElevenLabs.
          </Text>
        )}
        {done && (
          <>
            <Points
              title="You explained"
              items={data.understood}
              empty="Nothing explained in your own words yet."
            />
            <Points
              title="Still open"
              items={data.unclear}
              empty="Nothing left open from this conversation."
            />
            <View style={{ marginTop: 22, gap: 12 }}>
              <Button
                testID="voice-keep-talking"
                disabled={status !== "connected"}
                onPress={keepTalking}
              >
                Keep talking
              </Button>
              {data.chatId && data.unclear.length > 0 && (
                <Button
                  secondary
                  testID="voice-send-open"
                  busy={sending}
                  disabled={sent || status !== "connected"}
                  onPress={() => void send()}
                >
                  {sent ? "Sent to your session" : "Continue by text"}
                </Button>
              )}
              {sendError && <Notice error>{sendError}</Notice>}
            </View>
            {data.boards.length > 0 && (
              <View style={styles.section}>
                <Text style={ui.subtitle}>On screen</Text>
                {data.boards.map((board, index) => (
                  <View key={index} style={[ui.panel, { marginTop: 12 }]}>
                    <VoiceBoardView
                      boards={data.boards}
                      index={index}
                      background={colors.surface}
                    />
                  </View>
                ))}
              </View>
            )}
            {data.turns.length > 0 && (
              <View style={styles.section}>
                <Button secondary onPress={() => setShowAll(!showAll)}>
                  {showAll ? "Hide the conversation" : "Read the conversation"}
                </Button>
                {showAll &&
                  data.turns.map((turn, index) => (
                    <View key={index} style={{ marginTop: 20 }}>
                      <Text style={ui.subtitle}>
                        {turn.role === "tutor" ? "Tutor" : "You"}
                      </Text>
                      <Text
                        selectable
                        style={[ui.prose, turn.role === "learner" && ui.muted]}
                      >
                        {turn.text}
                      </Text>
                    </View>
                  ))}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
function Points({
  title,
  items,
  empty,
}: {
  title: string;
  items: string[];
  empty: string;
}) {
  return (
    <View style={styles.section}>
      <Text style={ui.subtitle}>{title}</Text>
      {items.length ? (
        items.map((item, index) => (
          <View key={index} style={styles.point}>
            <Text style={[ui.prose, ui.muted]}>–</Text>
            <Text selectable style={[ui.prose, { flex: 1 }]}>
              {item}
            </Text>
          </View>
        ))
      ) : (
        <Text style={[ui.prose, ui.muted, { marginTop: 8 }]}>{empty}</Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 26, paddingBottom: 50 },
  section: { marginTop: 34 },
  point: { flexDirection: "row", gap: 10, marginTop: 8 },
});
