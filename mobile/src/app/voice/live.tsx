import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { randomUUID } from "expo-crypto";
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
import { LiveCaption } from "../../components/LiveCaption";
import { usePointing } from "../../state/usePointing";
import { VoiceBoardView } from "../../components/VoiceBoardView";
import { reportPlane } from "../../lib/visual";
import {
  catalogue,
  INTERRUPTED,
  openScene,
  readScenes,
} from "../../lib/lesson";
import { VoiceMeter } from "../../components/VoiceMeter";
import { useConnection } from "../../state/Connection";
import { isInputMuted } from "../../../modules/input-mute";
import { muteInMixer } from "../../lib/microphone";
import { hear, hush, newCaptions, type Timing } from "../../lib/captions";
import {
  boardOf,
  CALL_LIMIT,
  clock,
  DRAWINGS,
  emptyCall,
  liveCall,
  PAUSE_LIMIT,
  PAUSE_WARNING,
  readLanguage,
  seenBoards,
  shownIn,
  tooLate,
  whileCalling,
  type LiveEvent,
  type VoicePreparing,
  type VoiceStart,
} from "../../lib/voice";
import { colors, MAX_COLUMN, ui } from "../../theme";

const NOT_STARTED =
  "The call could not start. Check your connection, and that your ElevenLabs account has minutes left.";

/** The parts of the service's own events that the SDK does not hand over. */
interface IncomingEvent {
  type: string;
  audio_event?: { event_id: number; alignment?: Timing };
  text_response_part?: { event_id: number; text?: string };
  client_tool_call?: { event_id?: number };
}
/** The voice pauses for breath between sentences without giving the floor. */
function useSteady(speaking: boolean): boolean {
  const [steady, setSteady] = useState(speaking);
  useEffect(() => {
    const timer = setTimeout(() => setSteady(speaking), speaking ? 0 : 900);
    return () => clearTimeout(timer);
  }, [speaking]);
  return steady;
}
/** The newest words of a long answer, from a word's start. */
const tail = (text: string, limit = 150) =>
  text.length <= limit ? text : `…${text.slice(-limit).replace(/^\S*\s/, "")}`;

export default function LiveVoiceScreen() {
  return (
    <ConversationProvider>
      <LiveCall />
    </ConversationProvider>
  );
}

function LiveCall() {
  useKeepAwake();
  const params = useLocalSearchParams<{
    topic?: string;
    chatId?: string;
    fromId?: string;
    language?: string;
  }>();
  const { topic, chatId, fromId } = params;
  const language = readLanguage(params.language);
  const { request, status: computer } = useConnection();
  const { startSession, endSession, sendUserActivity, sendContextualUpdate } =
    useConversationControls();
  const { status } = useConversationStatus();
  const isSpeaking = useSteady(useConversationMode().isSpeaking);
  const { setMuted } = useConversationInput();
  const [call, setCall] = useState(emptyCall);
  /** The tools answer at once, so they need the call as it is now, not as it
   * was last drawn. */
  const now = useRef(emptyCall);
  const dispatch = useCallback((event: LiveEvent) => {
    now.current = liveCall(now.current, event);
    setCall(now.current);
  }, []);
  /** The reply whose tool is about to run. */
  const asking = useRef<number | undefined>(undefined);
  const [held] = useState(() => new Map<string, number>());
  const [title, setTitle] = useState(topic ?? "Voice");
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [ending, setEnding] = useState(false);
  const [transcript, setTranscript] = useState(false);
  const [board, setBoard] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  /** iOS is muting the microphone, so nothing said reaches the tutor. */
  const [deaf, setDeaf] = useState(false);
  const [prepared, setPrepared] = useState(false);
  /** Names the lesson, so asking again gets the same one, also after an error. */
  const [lesson] = useState(() => randomUUID());
  /** Seconds the lesson has been in preparation. Null when it is not. */
  const [waited, setWaited] = useState<number | null>(null);
  /** The learner chose not to wait for it. */
  const [hurried, setHurried] = useState(false);
  /** The computer has the lesson in hand, so it can also be told to drop it. */
  const [underway, setUnderway] = useState(false);
  const hurry = useRef({ chosen: false, now: () => {} });
  const startNow = () => {
    hurry.current.chosen = true;
    hurry.current.now();
    setHurried(true);
  };
  const [conversation, setConversation] = useState<string | null>(null);
  const session = useRef<string | null>(null);
  const started = useRef(false);
  const connected = useRef(false);
  const left = useRef(false);
  const voice = useRef(0);
  const spoken = useRef(false);
  const hungUp = useRef(false);
  const [captions] = useState(newCaptions);
  // The tutor asks for boards much faster than it speaks.
  const waiting = call.coming.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(
      () => dispatch({ type: "tick", captions, now: Date.now() }),
      80,
    );
    return () => clearInterval(timer);
  }, [waiting, captions, dispatch]);
  const [pausedFor, setPausedFor] = useState(0);
  const { width, height } = useWindowDimensions();
  /** Room for the board, so a drawing is never cut. */
  const [stage, setStage] = useState(0);

  /** The recap screen reports the end, so it can wait for the computer. */
  const leave = useCallback((id: string | null, conversationId?: string) => {
    if (left.current) return;
    left.current = true;
    if (id && conversationId) {
      shownIn.set(id, seenBoards(now.current));
      router.replace({
        pathname: "/voice/[id]",
        params: { id, conversationId },
      });
    } else if (router.canGoBack()) router.back();
    else router.replace("/");
  }, []);

  const begin = useCallback(async () => {
    setError(null);
    setPrepared(false);
    setUnderway(false);
    const from = Date.now();
    const clockTimer = setInterval(
      () => setWaited(Math.floor((Date.now() - from) / 1000)),
      1000,
    );
    setWaited(0);
    try {
      const ask = () =>
        request<VoiceStart | VoicePreparing>("POST", "/api/mobile/voice", {
          // An earlier conversation brings its own topic and session, and goes
          // alone so that an older computer refuses it instead of starting over.
          ...(fromId
            ? { fromId }
            : { ...(topic ? { topic } : {}), ...(chatId ? { chatId } : {}) }),
          language,
          // An older computer knows only this, and answers with a plan at most.
          plan: true,
          lesson,
          ...(hurry.current.chosen ? { skip: true } : {}),
        });
      const chosen = new Promise<VoicePreparing>((resolve) => {
        hurry.current.now = () => resolve({ preparing: true });
      });
      let start: VoiceStart | VoicePreparing = { preparing: true };
      while ("preparing" in start) {
        if (left.current) return;
        start = await (hurry.current.chosen
          ? ask()
          : Promise.race([ask(), chosen]));
        if ("preparing" in start) setUnderway(true);
      }
      if (left.current) return;
      const scenes = readScenes(start.scenes);
      const list = catalogue(scenes, language);
      session.current = start.id;
      setTitle(start.topic);
      setPrepared(true);
      let conversationId: string | undefined;
      // If it fails the call can still work, and the screen says when it is deaf.
      await muteInMixer().catch((e) => console.warn("Mixer mute", e));
      if (left.current) return;
      startSession({
        conversationToken: start.token,
        connectionType: "webrtc",
        dynamicVariables: {
          ...start.variables,
          ...(list ? { scenes: list } : {}),
        },
        clientTools: {
          show_scene: (input: Record<string, unknown>) => {
            const event = asking.current;
            const { text, board } = openScene(
              scenes,
              now.current,
              input,
              event,
              held,
            );
            if (board) {
              dispatch({ type: "board", board, now: Date.now(), event });
              setBoard(null);
            }
            return text;
          },
          ...Object.fromEntries(
            ["show_on_screen", ...DRAWINGS].map((tool) => [
              tool,
              (input: Record<string, unknown>) => {
                // The tutor waits for the report before speaking of the drawing,
                // and a refused one leaves the board as it was.
                const report =
                  tool === "draw_plane" ? reportPlane(input) : null;
                if (report && !report.drawn) return report.text;
                const event = asking.current;
                if (tooLate(now.current, event)) return INTERRUPTED;
                dispatch({
                  type: "board",
                  board: boardOf(tool, input),
                  now: Date.now(),
                  event,
                });
                setBoard(null);
                return report?.text;
              },
            ]),
          ),
        },
        onConnect: (props) => {
          connected.current = true;
          conversationId = props.conversationId;
          setConversation(props.conversationId);
        },
        onIncomingEvent: (event: IncomingEvent) => {
          if (event.type === "audio" && event.audio_event)
            hear(
              captions,
              event.audio_event.event_id,
              event.audio_event.alignment,
              Date.now(),
            );
          else if (event.type === "client_tool_call")
            // Arrives here right before the tool runs.
            asking.current = event.client_tool_call?.event_id;
          else if (event.type === "agent_chat_response_part") {
            const part = event.text_response_part;
            if (part?.text)
              dispatch({ type: "part", text: part.text, event: part.event_id });
          }
        },
        onInterruption: () => {
          hush(
            captions,
            Date.now(),
            now.current.turns.findLast(({ role }) => role === "tutor")?.event,
          );
          const missed = now.current.coming.map(({ title }) => title);
          dispatch({ type: "interrupted" });
          if (!missed.length) return;
          whileCalling(() =>
            sendContextualUpdate(
              language === "en"
                ? `The interruption came first: these boards were not shown: ${missed.join(", ")}.`
                : `La interrupción llegó antes: estas pizarras no se mostraron: ${missed.join(", ")}.`,
            ),
          );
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
            original: event.original_agent_response,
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
      const message =
        e instanceof Error ? e.message : "Could not start the call.";
      setError(
        fromId && message === "Choose a topic to talk about."
          ? "Update LearnHarness on your computer to keep talking."
          : message,
      );
    } finally {
      clearInterval(clockTimer);
      setWaited(null);
    }
  }, [
    request,
    topic,
    chatId,
    fromId,
    language,
    lesson,
    startSession,
    sendContextualUpdate,
    leave,
    captions,
    dispatch,
    held,
  ]);

  useEffect(() => {
    if (started.current || computer !== "connected") return;
    started.current = true;
    void begin();
  }, [begin, computer]);

  // Tell the computer which call this is as soon as possible: with the id, it
  // can recover everything even if this phone stops here.
  useEffect(() => {
    if (!conversation || !session.current || computer !== "connected") return;
    let retry: ReturnType<typeof setTimeout>;
    let stopped = false;
    const report = () =>
      request("POST", `/api/mobile/voice/${session.current}`, {
        conversationId: conversation,
      }).catch(() => {
        if (!stopped) retry = setTimeout(report, 5000);
      });
    void report();
    return () => {
      stopped = true;
      clearTimeout(retry);
    };
  }, [conversation, computer, request]);

  useEffect(() => {
    if (!conversation) return;
    const from = Date.now();
    const timer = setInterval(() => {
      setSeconds((Date.now() - from) / 1000);
      setDeaf(isInputMuted());
    }, 1000);
    return () => clearInterval(timer);
  }, [conversation]);

  const end = useCallback(() => {
    hungUp.current = true;
    setEnding(true);
    endSession();
    if (!connected.current) leave(null);
  }, [endSession, leave]);

  // While paused, activity signals keep the tutor from filling the silence.
  useEffect(() => {
    if (!paused || ending) return;
    const from = Date.now();
    const hold = () => {
      const passed = (Date.now() - from) / 1000;
      setPausedFor(passed);
      if (passed >= PAUSE_LIMIT) {
        clearInterval(timer);
        end();
        return;
      }
      if (!whileCalling(sendUserActivity)) clearInterval(timer);
    };
    const timer = setInterval(hold, 1000);
    hold();
    return () => clearInterval(timer);
  }, [paused, ending, sendUserActivity, end]);

  const togglePause = () => {
    const next = !paused;
    const sent = whileCalling(() => {
      setMuted(next);
      if (next)
        sendContextualUpdate(
          language === "en"
            ? "The learner paused to think. Wait in silence."
            : "El estudiante pausó para pensar. Espera en silencio.",
        );
    });
    if (sent) setPaused(next);
  };
  const pauseLeft = paused ? PAUSE_LIMIT - pausedFor : PAUSE_LIMIT;
  const live = status === "connected";
  const state = error
    ? "Not connected"
    : ending
      ? "Ending"
      : !live
        ? prepared || computer !== "connected"
          ? "Connecting"
          : "Preparing the lesson"
        : paused
          ? pauseLeft <= PAUSE_WARNING
            ? `Paused · ends in ${clock(pauseLeft)}`
            : "Paused"
          : deaf
            ? "Mic muted · unmute or restart the app"
            : isSpeaking
              ? "Speaking"
              : call.turns.at(-1)?.role === "learner"
                ? "Thinking"
                : "Listening";
  const heard = useCallback(() => (paused ? 0 : voice.current), [paused]);
  const shown = board ?? call.boards.length - 1;
  const current = call.boards[shown];
  const last = call.turns.at(-1);
  const answer = last?.role === "learner" ? last.text : "";
  // The question stays in sight until the tutor replies.
  const reply = call.turns.findLast(({ role }) => role === "tutor");
  const focus = usePointing(
    call.boards,
    reply,
    captions,
    isSpeaking && !answer && board === null && !transcript,
  );
  const wide = width >= 700;
  const beside = wide && width > height && !!current;
  const words = (large: boolean) => {
    const size = wide
      ? { fontSize: large ? 32 : 25, lineHeight: large ? 44 : 35 }
      : { fontSize: large ? 25 : 20, lineHeight: large ? 35 : 28 };
    const small = {
      fontSize: size.fontSize * 0.8,
      lineHeight: size.lineHeight * 0.8,
    };
    return (
      <View style={{ gap: 12 }}>
        {reply && (
          <LiveCaption
            // A new reply starts dark; the same one growing keeps its place.
            key={reply.event}
            text={reply.text}
            event={reply.event}
            captions={captions}
            speaking={isSpeaking}
            whole={reply.raw === undefined}
            corrected={!!reply.corrected}
            premise={height >= 700 && (wide || !answer)}
            style={answer ? { ...small, color: colors.muted } : size}
          />
        )}
        {!!answer && (
          <Text style={[ui.prose, small]}>
            {tail(answer, large ? 260 : 110)}
          </Text>
        )}
      </View>
    );
  };
  const nearEnd = seconds >= CALL_LIMIT - 120;

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom", "left", "right"]}>
      <View style={styles.header}>
        <Text numberOfLines={1} style={[ui.label, { flex: 1 }]}>
          {title}
        </Text>
        <Text
          style={[ui.label, { color: nearEnd ? colors.accent : colors.muted }]}
        >
          {clock(seconds)}
          {nearEnd ? ` / ${clock(CALL_LIMIT)}` : ""}
        </Text>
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
                {item.role === "tutor" ? "Tutor" : "You"}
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
        <View style={[{ flex: 1 }, beside && styles.row]}>
          <View style={{ flex: beside ? 3 : 1 }}>
            <ScrollView
              style={{ flex: 1 }}
              onLayout={(event) => setStage(event.nativeEvent.layout.height)}
              contentContainerStyle={styles.stage}
              alwaysBounceVertical={false}
            >
              {error ? (
                <View style={{ gap: 18 }}>
                  <Text style={[ui.prose, { textAlign: "center" }]}>
                    {error}
                  </Text>
                  <Button
                    disabled={computer !== "connected"}
                    onPress={() => void begin()}
                  >
                    Try again
                  </Button>
                </View>
              ) : current ? (
                <VoiceBoardView
                  key={shown}
                  boards={call.boards}
                  index={shown}
                  animate={board === null}
                  focus={focus}
                  size={wide ? 24 : undefined}
                  // Without the padding.
                  room={stage - 56}
                />
              ) : last ? (
                // Nothing on the board yet: the words take its place.
                words(true)
              ) : (
                <View style={{ gap: 18, alignItems: "center" }}>
                  <Text style={[ui.prose, styles.placeholder]}>
                    {computer !== "connected" && !conversation
                      ? "Waiting for your computer…"
                      : prepared || waited === null
                        ? "Your tutor is joining…"
                        : "Preparing your lesson: its example, drawings and formulas. It takes about a minute."}
                  </Text>
                  {!prepared && waited !== null && (
                    <>
                      <Text style={[ui.subtitle, styles.clock]}>
                        {clock(waited)}
                      </Text>
                      {underway && !hurried && (
                        <Pressable
                          accessibilityRole="button"
                          onPress={startNow}
                          hitSlop={12}
                        >
                          <Text style={ui.subtitle}>Start now, without it</Text>
                        </Pressable>
                      )}
                    </>
                  )}
                </View>
              )}
            </ScrollView>
            {call.boards.length > 1 && (
              <View style={styles.pager}>
                <IconButton
                  icon={ChevronLeft}
                  label="Previous board"
                  disabled={shown <= 0}
                  onPress={() => setBoard(shown - 1)}
                />
                <Text style={[ui.label, { fontSize: 13, color: colors.muted }]}>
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
          </View>
          {current && last && (
            // A long question scrolls: it must not push the board away.
            <ScrollView
              style={
                beside
                  ? { flex: 2 }
                  : { flexGrow: 0, flexShrink: 0, maxHeight: height * 0.35 }
              }
              contentContainerStyle={[
                styles.caption,
                wide && { minHeight: 180 },
                beside && { flexGrow: 1 },
              ]}
              alwaysBounceVertical={false}
            >
              {words(false)}
            </ScrollView>
          )}
        </View>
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
          borderColor: selected ? colors.accent : colors.border,
          backgroundColor: selected ? colors.accent : colors.surface,
        }}
      >
        <Icon
          size={large ? 28 : 22}
          strokeWidth={1.6}
          color={selected ? colors.onAccent : colors.text}
        />
      </View>
      <Text style={[ui.label, { fontSize: 13, color: colors.muted }]}>
        {label}
      </Text>
    </Pressable>
  );
}
const column = {
  width: "100%",
  maxWidth: MAX_COLUMN,
  alignSelf: "center",
} as const;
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
  row: { flexDirection: "row", paddingHorizontal: 12 },
  stage: {
    ...column,
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  clock: { fontVariant: ["tabular-nums"] },
  placeholder: { color: colors.faint, textAlign: "center" },
  transcript: { ...column, paddingHorizontal: 24, paddingVertical: 20 },
  pager: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
  },
  // Fixed room for a sentence, so the board does not jump with every phrase.
  caption: {
    ...column,
    justifyContent: "center",
    minHeight: 156,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-evenly",
    paddingTop: 10,
    paddingBottom: 14,
  },
});
