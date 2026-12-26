import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useKeepAwake } from "expo-keep-awake";
import {
  ConversationProvider,
  useConversationControls,
  useConversationInput,
  useConversationMode,
  useConversationStatus,
} from "@elevenlabs/react-native";
import {
  ChevronLeft,
  ChevronRight,
  MessageSquareText,
  Pause,
  Play,
  X,
} from "lucide-react-native";
import { Button, IconButton } from "../../components/Controls";
import { Prose } from "../../components/Prose";
import { VoiceMeter } from "../../components/VoiceMeter";
import { useConnection } from "../../state/Connection";
import {
  clock,
  emptyCall,
  liveCall,
  whileCalling,
  type VoiceStart,
} from "../../lib/voice";
import { colors, ui } from "../../theme";

const NOT_STARTED =
  "The call could not start. Check your connection, and that your ElevenLabs account has minutes left.";

export default function LiveVoiceScreen() {
  return (
    <ConversationProvider>
      <LiveCall />
    </ConversationProvider>
  );
}

function LiveCall() {
  useKeepAwake();
  const { topic, chatId } = useLocalSearchParams<{
    topic?: string;
    chatId?: string;
  }>();
  const { request, status: computer } = useConnection();
  const { startSession, endSession, sendUserActivity, sendContextualUpdate } =
    useConversationControls();
  const { status } = useConversationStatus();
  const { isSpeaking } = useConversationMode();
  const { setMuted } = useConversationInput();
  const [call, dispatch] = useReducer(liveCall, emptyCall);
  const [title, setTitle] = useState(topic ?? "Voice");
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [ending, setEnding] = useState(false);
  const [transcript, setTranscript] = useState(false);
  const [board, setBoard] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [conversation, setConversation] = useState<string | null>(null);
  const session = useRef<string | null>(null);
  const started = useRef(false);
  const connected = useRef(false);
  const left = useRef(false);
  const voice = useRef(0);
  const spoken = useRef(false);
  const hungUp = useRef(false);

  /** The recap screen reports the end, so it can wait for the computer. */
  const leave = useCallback((id: string | null, conversationId?: string) => {
    if (left.current) return;
    left.current = true;
    if (id && conversationId)
      router.replace({
        pathname: "/voice/[id]",
        params: { id, conversationId },
      });
    else if (router.canGoBack()) router.back();
    else router.replace("/");
  }, []);

  const begin = useCallback(async () => {
    setError(null);
    try {
      const start = await request<VoiceStart>("POST", "/api/mobile/voice", {
        ...(topic ? { topic } : {}),
        ...(chatId ? { chatId } : {}),
      });
      if (left.current) return;
      session.current = start.id;
      setTitle(start.topic);
      let conversationId: string | undefined;
      startSession({
        conversationToken: start.token,
        connectionType: "webrtc",
        dynamicVariables: start.variables,
        clientTools: {
          show_on_screen: (input: Record<string, unknown>) => {
            dispatch({
              type: "board",
              board: {
                title: String(input.title ?? ""),
                markdown: String(input.markdown ?? ""),
              },
            });
            setBoard(null);
          },
        },
        onConnect: (props) => {
          connected.current = true;
          conversationId = props.conversationId;
          setConversation(props.conversationId);
        },
        onMessage: ({ message, role, event_id }) => {
          spoken.current = true;
          dispatch({
            type: "message",
            role: role === "user" ? "learner" : "tutor",
            text: message,
            event: event_id,
          });
        },
        onVadScore: ({ vadScore }) => {
          voice.current = vadScore;
        },
        onAgentResponseCorrection: (event) =>
          dispatch({
            type: "correction",
            text: event.corrected_agent_response,
            event: event.event_id,
          }),
        onDisconnect: () => {
          if (!connected.current) return;
          if (spoken.current || hungUp.current) {
            leave(start.id, conversationId);
            return;
          }
          // Connected and dropped before a word: there is nothing to recap.
          connected.current = false;
          setConversation(null);
          setError(NOT_STARTED);
        },
        onError: (message) => {
          if (!connected.current)
            setError(
              /permission|denied|not allowed/i.test(message)
                ? "Allow the microphone for LearnHarness in the Settings app."
                : NOT_STARTED,
            );
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the call.");
    }
  }, [request, topic, chatId, startSession, leave]);

  useEffect(() => {
    if (started.current || computer !== "connected") return;
    started.current = true;
    void begin();
  }, [begin, computer]);

  // Tell the computer which call this is as soon as possible: with the id, it
  // can recover everything even if this phone stops here.
  useEffect(() => {
    if (!conversation || !session.current || computer !== "connected") return;
    request("POST", `/api/mobile/voice/${session.current}`, {
      conversationId: conversation,
    }).catch(() => {});
  }, [conversation, computer, request]);

  useEffect(() => {
    if (!conversation) return;
    const from = Date.now();
    const timer = setInterval(
      () => setSeconds((Date.now() - from) / 1000),
      1000,
    );
    return () => clearInterval(timer);
  }, [conversation]);

  // While paused, activity signals keep the tutor from filling the silence.
  useEffect(() => {
    if (!paused || ending) return;
    const hold = () => {
      if (!whileCalling(sendUserActivity)) clearInterval(timer);
    };
    const timer = setInterval(hold, 1500);
    hold();
    return () => clearInterval(timer);
  }, [paused, ending, sendUserActivity]);

  const togglePause = () => {
    const next = !paused;
    const sent = whileCalling(() => {
      setMuted(next);
      if (next)
        sendContextualUpdate(
          "El estudiante pausó para pensar. Espera en silencio.",
        );
    });
    if (sent) setPaused(next);
  };
  const end = () => {
    hungUp.current = true;
    setEnding(true);
    if (connected.current) endSession();
    else {
      endSession();
      leave(null);
    }
  };

  const live = status === "connected";
  const state = error
    ? "Not connected"
    : ending
      ? "Ending"
      : !live
        ? "Connecting"
        : paused
          ? "Paused"
          : isSpeaking
            ? "Speaking"
            : call.turns.at(-1)?.role === "learner"
              ? "Thinking"
              : "Listening";
  const heard = useCallback(() => (paused ? 0 : voice.current), [paused]);
  const shown = board ?? call.boards.length - 1;
  const current = call.boards[shown];
  const caption = call.turns.at(-1);

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom", "left", "right"]}>
      <View style={styles.header}>
        <Text numberOfLines={1} style={[ui.mono, { flex: 1 }]}>
          {title}
        </Text>
        <Text style={[ui.mono, { color: colors.muted }]}>{clock(seconds)}</Text>
      </View>
      <View style={styles.status} accessibilityLiveRegion="polite">
        {live ? (
          <VoiceMeter speaking={isSpeaking && !paused} heard={heard} />
        ) : (
          !error && <ActivityIndicator size="small" color={colors.muted} />
        )}
        <Text testID="voice-state" style={ui.subtitle}>
          {state}
        </Text>
      </View>

      {transcript ? (
        <FlatList
          inverted
          data={[...call.turns].reverse()}
          keyExtractor={(turn, index) => `${turn.event}.${turn.role}.${index}`}
          contentContainerStyle={styles.transcript}
          renderItem={({ item }) => (
            <View style={{ marginTop: 20 }}>
              <Text style={ui.subtitle}>
                {item.role === "tutor" ? "TUTOR" : "YOU"}
              </Text>
              <Text
                style={[
                  ui.prose,
                  item.role === "learner" && { color: colors.muted },
                ]}
              >
                {item.text}
              </Text>
            </View>
          )}
        />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.stage}
          alwaysBounceVertical={false}
        >
          {error ? (
            <View style={{ gap: 18 }}>
              <Text style={[ui.prose, { textAlign: "center" }]}>{error}</Text>
              <Button
                disabled={computer !== "connected"}
                onPress={() => void begin()}
              >
                Try again
              </Button>
            </View>
          ) : current ? (
            <View>
              {!!current.title && (
                <Text style={[ui.subtitle, { marginBottom: 10 }]}>
                  {current.title}
                </Text>
              )}
              <Prose text={current.markdown} />
            </View>
          ) : caption ? (
            // Nothing on the board yet: the words take its place.
            <Text
              style={[
                ui.prose,
                styles.words,
                caption.role === "learner" && { color: colors.muted },
              ]}
            >
              {caption.text}
            </Text>
          ) : (
            <Text style={[ui.prose, styles.placeholder]}>
              {computer !== "connected" && !conversation
                ? "Waiting for your computer…"
                : "Your tutor is joining…"}
            </Text>
          )}
        </ScrollView>
      )}
      {!transcript && call.boards.length > 1 && (
        <View style={styles.pager}>
          <IconButton
            icon={ChevronLeft}
            label="Previous board"
            disabled={shown <= 0}
            onPress={() => setBoard(shown - 1)}
          />
          <Text style={[ui.mono, { fontSize: 11, color: colors.muted }]}>
            {shown + 1} / {call.boards.length}
          </Text>
          <IconButton
            icon={ChevronRight}
            label="Next board"
            disabled={shown >= call.boards.length - 1}
            onPress={() =>
              setBoard(shown + 2 >= call.boards.length ? null : shown + 1)
            }
          />
        </View>
      )}
      {!transcript && current && caption && (
        // Keyed by turn, so each new one is read from its beginning.
        <ScrollView
          key={call.turns.length}
          style={styles.caption}
          contentContainerStyle={styles.captionContent}
        >
          <Text
            style={[
              ui.prose,
              { fontSize: 17, lineHeight: 24 },
              caption.role === "learner" && { color: colors.muted },
            ]}
          >
            {caption.text}
          </Text>
        </ScrollView>
      )}

      <View style={styles.controls}>
        <Control
          icon={MessageSquareText}
          label={transcript ? "Board" : "Text"}
          selected={transcript}
          onPress={() => setTranscript(!transcript)}
        />
        <Control
          icon={paused ? Play : Pause}
          label={paused ? "Resume" : "Think"}
          selected={paused}
          disabled={!live || ending}
          large
          onPress={togglePause}
        />
        <Control icon={X} label="End" disabled={ending} onPress={end} />
      </View>
    </SafeAreaView>
  );
}

function Control({
  icon: Icon,
  label,
  onPress,
  selected,
  disabled,
  large,
}: {
  icon: typeof X;
  label: string;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
  large?: boolean;
}) {
  const size = large ? 76 : 60;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      testID={`voice-${label.toLowerCase()}`}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        gap: 8,
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1,
          borderColor: selected ? colors.text : colors.border,
          backgroundColor: selected ? colors.text : colors.surface,
        }}
      >
        <Icon
          size={large ? 28 : 22}
          strokeWidth={1.6}
          color={selected ? colors.background : colors.text}
        />
      </View>
      <Text style={[ui.mono, { fontSize: 11, color: colors.muted }]}>
        {label}
      </Text>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    minHeight: 52,
    paddingHorizontal: 24,
  },
  status: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    minHeight: 34,
  },
  stage: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  placeholder: { color: colors.faint, textAlign: "center" },
  transcript: { paddingHorizontal: 24, paddingVertical: 20 },
  pager: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
  },
  words: { fontSize: 23, lineHeight: 33 },
  caption: {
    flexGrow: 0,
    maxHeight: 140,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  captionContent: { paddingHorizontal: 24, paddingVertical: 14 },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-evenly",
    paddingTop: 10,
    paddingBottom: 14,
  },
});
