import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Mic, Trash2 } from "lucide-react-native";
import { Header, Button, IconButton, Notice } from "../../components/Controls";
import { ConnectionBanner } from "../../components/ConnectionBanner";
import { Composer } from "../../components/Composer";
import { QuestionCard } from "../../components/QuestionCard";
import { AssistantPart, TranscriptMessage } from "../../components/Transcript";
import { Prose } from "../../components/Prose";
import { useConnection } from "../../state/Connection";
import { usePolling } from "../../state/usePolling";
import { useActivity } from "../../state/useActivity";
import { useDeleteSession } from "../../state/useDeleteSession";
import { useDraft } from "../../state/useDraft";
import { usePhotos } from "../../state/usePhotos";
import { useReadingPadding } from "../../state/useSplit";
import type {
  MessagePart,
  MobileMessage,
  SessionAction,
  SessionSnapshot,
} from "../../lib/contracts";
import { colors, ui } from "../../theme";
import { staleAnswers } from "../../lib/session-files";
import { RpcError } from "../../lib/transport";

type Row =
  | { key: string; kind: "user"; message: MobileMessage }
  | {
      key: string;
      kind: "part";
      part: MessagePart;
      first: boolean;
      last: boolean;
    };

/** Flatten messages into parts, newest first, for an inverted list: a long
 * session opens at its latest turn and renders only what is on screen. */
function rowsOf(messages: MobileMessage[]): Row[] {
  const rows: Row[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      rows.push({ key: message.id, kind: "user", message });
      continue;
    }
    message.parts.forEach((part, index) =>
      rows.push({
        key: `${message.id}.${index}`,
        kind: "part",
        part,
        first: index === 0,
        last: index === message.parts.length - 1,
      }),
    );
  }
  return rows.reverse();
}

export default function SessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { scope: connectionScope, demo, request, status } = useConnection();
  const path = `/api/mobile/chats/${encodeURIComponent(id)}`;
  const { data, error, refresh } = usePolling<SessionSnapshot>(path);
  const scope = `${connectionScope}.${id}`;
  const draft = useDraft(scope, !demo);
  const photos = usePhotos(scope, !demo);
  const noteActivity = useActivity(id);
  const deleteSession = useDeleteSession();
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [awaitingResponse, setAwaitingResponse] = useState(false);
  /** The question left aside for a plain message to the tutor. */
  const [writingFor, setWritingFor] = useState<string | null>(null);
  const padding = useReadingPadding();
  const rows = useMemo(() => rowsOf(data?.messages ?? []), [data?.messages]);
  const busy = !!data?.busy || awaitingResponse;
  const disabled = status !== "connected" || !data || submitting || busy;
  const question = data?.pendingQuestion ?? null;
  const writing = !!question && writingFor === question.toolCallId;
  const settled = !demo && !!data && !busy && !submitting && !data.error;
  useEffect(() => {
    if (!settled) return;
    void AsyncStorage.getAllKeys()
      .then((keys) => {
        const stale = staleAnswers(keys, scope, question);
        return stale.length ? AsyncStorage.multiRemove(stale) : undefined;
      })
      .catch(() => {});
    // The question's identity, not each poll's new copy of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, scope, question?.toolCallId, question?.occurrence?.messageId]);
  const action = async (body: SessionAction): Promise<boolean> => {
    if (submitting || status !== "connected") return false;
    setSubmitting(true);
    setActionError(null);
    try {
      await request("POST", path, body);
      setAwaitingResponse(body.type !== "stop");
      // Refresh after the acknowledged action, retaining all drafts on failure.
      await refresh();
      return true;
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Could not send. Your draft is saved.",
      );
      if (e instanceof RpcError && [409, 412].includes(e.status))
        await refresh();
      return false;
    } finally {
      setSubmitting(false);
      setAwaitingResponse(false);
    }
  };
  const send = async () => {
    const text = draft.text;
    const images = photos.photos;
    if (!data || (!text.trim() && !images.length)) return;
    const attached = images.length ? { images } : {};
    // The desktop takes a plain message only once nothing waits for an answer.
    if (
      question &&
      !(await action({
        type: "dismiss",
        toolCallId: question.toolCallId,
        occurrence: question.occurrence,
      }))
    )
      return;
    const body: SessionAction = data.pendingProblem
      ? {
          type: "thinking",
          problemCallId: data.pendingProblem.toolCallId,
          occurrence: data.pendingProblem.occurrence,
          text,
          ...attached,
        }
      : { type: "text", text, ...attached };
    if (await action(body)) {
      draft.clearSent(text);
      photos.clearSent(images);
    }
  };
  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        // Touches bubble here from every control and from scrolling.
        onTouchStart={noteActivity}
      >
        <Header
          title={data?.title ?? "Session"}
          right={
            !demo && data ? (
              <View style={{ flexDirection: "row" }}>
                {data.kind === "teach" && (
                  <IconButton
                    icon={Mic}
                    label="Talk about this session"
                    testID="session-voice-button"
                    onPress={() =>
                      router.push({
                        pathname: "/voice",
                        params: { chatId: id },
                      })
                    }
                  />
                )}
                <IconButton
                  icon={Trash2}
                  label="Delete session"
                  testID="session-delete"
                  disabled={disabled}
                  onPress={() =>
                    deleteSession(
                      {
                        id,
                        title: data.title || "Untitled session",
                        kind: "text",
                      },
                      () =>
                        router.canGoBack()
                          ? router.back()
                          : router.replace("/"),
                    )
                  }
                />
              </View>
            ) : undefined
          }
        />
        <ConnectionBanner />
        <FlatList
          testID="session-transcript"
          inverted
          data={rows}
          keyExtractor={(row) => row.key}
          renderItem={({ item }) =>
            item.kind === "user" ? (
              <TranscriptMessage message={item.message} />
            ) : (
              <AssistantPart
                part={item.part}
                first={item.first}
                last={item.last}
              />
            )
          }
          initialNumToRender={8}
          maxToRenderPerBatch={6}
          windowSize={11}
          contentContainerStyle={{
            paddingHorizontal: padding,
            paddingTop: 24,
            paddingBottom: 24,
          }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          // Inverted: the footer is the top of the transcript, the header its end.
          ListFooterComponent={
            data ? (
              <View>
                <Text style={[ui.subtitle, { marginBottom: 18 }]}>
                  {data.kind === "practice"
                    ? "Practice session"
                    : "Teaching session"}
                </Text>
                {data.messages.length === 0 && !data.busy && (
                  <View style={{ paddingVertical: 65 }}>
                    <Text style={[ui.prose, ui.muted]}>
                      Ask a question to begin this session.
                    </Text>
                  </View>
                )}
              </View>
            ) : error ? undefined : (
              <ActivityIndicator
                color={colors.muted}
                style={{ marginTop: 60 }}
              />
            )
          }
          ListHeaderComponent={
            data ? (
              <View>
                {data.pendingQuestion && !busy && (
                  <QuestionCard
                    key={`${data.pendingQuestion.toolCallId}.${data.pendingQuestion.occurrence?.messageId}`}
                    scope={scope}
                    onType={noteActivity}
                    persistentDraft={!demo}
                    question={data.pendingQuestion}
                    disabled={disabled}
                    submitting={submitting}
                    acceptsImages={data.acceptsImages}
                    onAnswer={(fields) => {
                      const question = data.pendingQuestion!;
                      return action({
                        type: "answer",
                        toolCallId: question.toolCallId,
                        occurrence: question.occurrence,
                        ...fields,
                      });
                    }}
                    writing={writing}
                    onWrite={
                      demo
                        ? undefined
                        : () =>
                            setWritingFor(writing ? null : question!.toolCallId)
                    }
                    onSkip={() => {
                      const question = data.pendingQuestion!;
                      void action({
                        type: "dismiss",
                        toolCallId: question.toolCallId,
                        occurrence: question.occurrence,
                      });
                    }}
                  />
                )}
                {data.pendingProblem && !busy && (
                  <View style={[ui.panel, { marginTop: 10 }]}>
                    <Text style={ui.subtitle}>Work through it</Text>
                    <Prose text={data.pendingProblem.statement} />
                    <Text
                      style={[ui.prose, { color: colors.muted, fontSize: 16 }]}
                    >
                      {demo
                        ? "Add your reasoning to reveal the prepared example solution."
                        : "Share your reasoning or answer below. You can ask for a hint too."}
                    </Text>
                    <Button
                      secondary
                      disabled={disabled}
                      style={{ marginTop: 18 }}
                      onPress={() => {
                        const problem = data.pendingProblem!;
                        void action({
                          type: "dismiss-problem",
                          problemCallId: problem.toolCallId,
                          occurrence: problem.occurrence,
                        });
                      }}
                    >
                      Skip this problem
                    </Button>
                  </View>
                )}
                {data.unsupportedInteraction && (
                  <Notice>
                    {data.unsupportedInteraction} Open this session on your
                    computer to continue.
                  </Notice>
                )}
                {busy && (
                  <View
                    testID="response-working"
                    style={[ui.row, { marginVertical: 20 }]}
                  >
                    <ActivityIndicator size="small" color={colors.muted} />
                    <Text
                      style={[ui.label, { color: colors.muted, fontSize: 13 }]}
                    >
                      Working on your computer…
                    </Text>
                  </View>
                )}
                {data.error && (
                  <View style={{ gap: 14 }}>
                    <Notice error>{data.error}</Notice>
                    <Button
                      secondary
                      disabled={disabled}
                      onPress={() => void action({ type: "retry" })}
                    >
                      Try again
                    </Button>
                  </View>
                )}
                {!busy && data.canNext && (
                  <Button
                    testID="next-problem-button"
                    disabled={disabled}
                    onPress={() => void action({ type: "next" })}
                    style={{ marginTop: 12 }}
                  >
                    Next problem
                  </Button>
                )}
                {!busy &&
                  data.canContinue &&
                  !data.pendingQuestion &&
                  !data.pendingProblem &&
                  !data.error && (
                    <Button
                      testID="continue-button"
                      secondary
                      disabled={disabled}
                      onPress={() => void action({ type: "continue" })}
                      style={{ marginTop: 12 }}
                    >
                      Continue
                    </Button>
                  )}
              </View>
            ) : undefined
          }
        />
        <View style={{ paddingHorizontal: Math.max(0, padding - 20) }}>
          {(actionError || error) && (
            <Notice error>{actionError || error}</Notice>
          )}
          {(!question || writing) &&
          !data?.unsupportedInteraction &&
          (!demo || !!data?.pendingProblem) ? (
            <Composer
              value={draft.text}
              onChange={(text) => {
                noteActivity();
                draft.change(text);
              }}
              onSend={() => void send()}
              photos={data?.acceptsImages ? photos : undefined}
              busy={busy || submitting}
              onStop={busy ? () => void action({ type: "stop" }) : undefined}
              disabled={status !== "connected" || !data || !draft.ready}
              placeholder={
                data?.pendingProblem
                  ? "Your reasoning or answer…"
                  : "Type, or say it aloud…"
              }
              label={
                data?.pendingProblem
                  ? "Your thinking"
                  : writing
                    ? "To the tutor. Sending skips the question, without marking it wrong."
                    : undefined
              }
            />
          ) : busy ? (
            <View style={{ padding: 18 }}>
              <Button secondary onPress={() => void action({ type: "stop" })}>
                Stop response
              </Button>
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
