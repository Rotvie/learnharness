import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Check, Mic, Square } from "lucide-react-native";
import type { AnswerFields, PendingQuestion } from "../lib/contracts";
import { questionScope } from "../lib/session-files";
import { toggleValue } from "../lib/session-state";
import { useDictation } from "../state/useDictation";
import { useDraft } from "../state/useDraft";
import { usePhotos } from "../state/usePhotos";
import { useStored } from "../state/useStored";
import { colors, fonts, ui } from "../theme";
import { Appear } from "./Appear";
import { Button, IconButton } from "./Controls";
import { MathPress } from "./Math";
import { PhotoButtons, PhotoPaste, PhotoStrip } from "./Photos";
import { CompactProse, Prose } from "./Prose";

interface Choice {
  values: string[];
  dontKnow: boolean;
  otherSelected: boolean;
  other: string;
  thinking: string;
  /** Null until the learner picks one: a preset would be read as a choice. */
  confidence: number | null;
}
const NOTHING: Choice = {
  values: [],
  dontKnow: false,
  otherSelected: false,
  other: "",
  thinking: "",
  confidence: null,
};

export function QuestionCard({
  question,
  scope,
  persistentDraft = true,
  disabled,
  submitting,
  acceptsImages,
  onAnswer,
  onSkip,
  writing,
  onWrite,
  onType,
}: {
  question: PendingQuestion;
  scope: string;
  persistentDraft?: boolean;
  /** Offline or between turns: blocks sending, never filling in the answer. */
  disabled: boolean;
  submitting: boolean;
  acceptsImages?: boolean;
  onAnswer: (fields: AnswerFields) => Promise<boolean>;
  onSkip: () => void;
  /** The message box is open, to write to the tutor instead of answering. */
  writing: boolean;
  onWrite?: () => void;
  /** Typing: the keyboard is outside the app, so its touches are not seen. */
  onType?: () => void;
}) {
  const own = questionScope(scope, question);
  const choice = useStored(`${own}.choice`, NOTHING, persistentDraft);
  const { values, dontKnow, otherSelected, other, thinking, confidence } =
    choice.value;
  const set = (fields: Partial<Choice>) =>
    choice.change((current) => ({ ...current, ...fields }));
  const answer = useDraft(own, persistentDraft);
  const changeAnswer = (text: string) => {
    answer.change(text);
    if (dontKnow && text.trim()) set({ dontKnow: false });
  };
  const photos = usePhotos(own, persistentDraft);
  const dictation = useDictation(answer.text, changeAnswer);
  const needsConfidence =
    question.kind === "quiz" &&
    !dontKnow &&
    values.length > 0 &&
    confidence === null;
  const answered =
    dontKnow ||
    (question.mode === "text"
      ? !!answer.text.trim() || photos.photos.length > 0
      : values.length > 0 || (otherSelected && !!other.trim()));
  const valid = answered && !needsConfidence;
  const submit = async () => {
    dictation.stop();
    const text = answer.text;
    const images = photos.photos;
    const accepted = await onAnswer({
      dontKnow,
      ...(dontKnow
        ? {}
        : {
            values,
            text: text.trim() || undefined,
            other: otherSelected ? other.trim() : undefined,
            confidence:
              question.kind === "quiz" ? (confidence ?? undefined) : undefined,
          }),
      thinking: thinking.trim() || undefined,
      ...(images.length ? { images } : {}),
    });
    if (accepted) {
      choice.change(() => NOTHING);
      answer.clearSent(text);
      photos.clearSent(images);
    }
  };
  return (
    <View testID="pending-question" style={styles.card}>
      <Text style={ui.subtitle}>
        {question.kind === "quiz"
          ? "Check your understanding"
          : question.kind === "explain"
            ? "In your own words"
            : "A question for you"}
      </Text>
      <Prose text={question.question} />
      {question.context && (
        <View style={{ marginBottom: 16 }}>
          <CompactProse
            text={question.context}
            fontSize={16}
            color={colors.muted}
          />
        </View>
      )}
      {question.mode === "multi-select" && (
        <Text
          style={[
            ui.label,
            { fontSize: 13, color: colors.muted, marginBottom: 12 },
          ]}
        >
          Choose all that apply
        </Text>
      )}
      {question.mode !== "text" ? (
        <View style={{ gap: 9 }}>
          {question.options.map((option, index) => {
            const selected = values.includes(option.value);
            const choose = () => {
              set({
                dontKnow: false,
                values: toggleValue(
                  values,
                  option.value,
                  question.mode === "multi-select",
                ),
                ...(question.mode !== "multi-select"
                  ? { otherSelected: false }
                  : {}),
              });
            };
            return (
              <Pressable
                key={option.value}
                accessibilityRole={
                  question.mode === "multi-select" ? "checkbox" : "radio"
                }
                accessibilityState={{ checked: selected, disabled: submitting }}
                accessibilityLabel={option.label}
                testID={`question-option-${index}`}
                disabled={submitting}
                onPress={choose}
                style={[styles.option, selected && styles.selected]}
              >
                <View
                  style={[
                    styles.check,
                    question.mode === "single-select" && { borderRadius: 11 },
                    selected && styles.checked,
                  ]}
                >
                  {selected && (
                    <Check
                      size={13}
                      color={colors.onAccent}
                      strokeWidth={2.5}
                    />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <MathPress.Provider value={submitting ? undefined : choose}>
                    <CompactProse text={option.label} fontSize={17} />
                    {option.description && (
                      <CompactProse
                        text={option.description}
                        fontSize={15}
                        color={colors.muted}
                      />
                    )}
                  </MathPress.Provider>
                </View>
              </Pressable>
            );
          })}
          {question.kind === "ask" && (
            <>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: otherSelected }}
                onPress={() => {
                  set({
                    otherSelected: !otherSelected,
                    dontKnow: false,
                    ...(question.mode !== "multi-select" ? { values: [] } : {}),
                  });
                }}
                disabled={submitting}
                style={[styles.option, otherSelected && styles.selected]}
              >
                <View style={[styles.check, otherSelected && styles.checked]} />
                <Text style={ui.prose}>Something else</Text>
              </Pressable>
              {otherSelected && (
                <TextInput
                  accessibilityLabel="Your other answer"
                  value={other}
                  onChangeText={(text) => {
                    onType?.();
                    set({ other: text });
                  }}
                  multiline
                  style={ui.input}
                  placeholder="Tell me…"
                  placeholderTextColor={colors.faint}
                />
              )}
            </>
          )}
        </View>
      ) : (
        <View style={styles.freeAnswer}>
          <PhotoPaste photos={acceptsImages ? photos : undefined}>
            <TextInput
              testID="question-answer-input"
              accessibilityLabel="Your answer"
              multiline
              value={answer.text}
              onChangeText={(text) => {
                onType?.();
                changeAnswer(text);
              }}
              editable={!submitting && !dictation.listening && answer.ready}
              placeholder="Put it in your own words…"
              placeholderTextColor={colors.faint}
              style={[
                ui.prose,
                { minHeight: 100, padding: 12, textAlignVertical: "top" },
              ]}
            />
          </PhotoPaste>
          <View style={{ alignItems: "flex-end" }}>
            <IconButton
              icon={dictation.listening ? Square : Mic}
              label={dictation.listening ? "Stop dictation" : "Dictate answer"}
              disabled={submitting}
              active={dictation.listening}
              onPress={() => void dictation.toggle()}
            />
          </View>
        </View>
      )}
      {question.kind !== "ask" && (
        <Pressable
          disabled={submitting}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: dontKnow }}
          testID="question-dont-know"
          onPress={() => {
            set({ dontKnow: !dontKnow, values: [] });
          }}
          style={[
            styles.option,
            { marginTop: 10 },
            dontKnow && styles.selected,
          ]}
        >
          <View
            style={[
              styles.check,
              question.mode === "single-select" && { borderRadius: 11 },
              dontKnow && styles.checked,
            ]}
          />
          <Text style={[ui.prose, { fontSize: 17 }]}>I don’t know yet</Text>
        </Pressable>
      )}
      {!dontKnow && question.kind === "quiz" && values.length > 0 && (
        <Appear style={{ marginTop: 22 }}>
          <Text style={ui.subtitle}>How confident are you?</Text>
          <View style={[ui.row, { gap: 5, marginTop: 10 }]}>
            {[0, 30, 50, 70, 90, 100].map((value) => (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={`${value}% confident`}
                accessibilityState={{ checked: confidence === value }}
                onPress={() => set({ confidence: value })}
                style={[
                  styles.confidence,
                  confidence === value && styles.checked,
                ]}
              >
                <Text
                  style={[
                    ui.label,
                    {
                      fontVariant: ["tabular-nums"],
                      color:
                        confidence === value ? colors.onAccent : colors.muted,
                    },
                  ]}
                >
                  {value}
                </Text>
              </Pressable>
            ))}
          </View>
        </Appear>
      )}
      <PhotoPaste photos={acceptsImages ? photos : undefined}>
        <TextInput
          accessibilityLabel="Your reasoning, optional"
          value={thinking}
          onChangeText={(text) => {
            onType?.();
            set({ thinking: text });
          }}
          editable={!submitting}
          multiline
          placeholder="Your reasoning (optional)…"
          placeholderTextColor={colors.faint}
          style={[
            ui.input,
            {
              marginTop: 18,
              minHeight: 60,
              fontFamily: fonts.prose,
              fontSize: 17,
            },
          ]}
        />
      </PhotoPaste>
      {acceptsImages && (
        <>
          <View style={[ui.row, { marginTop: 8 }]}>
            <PhotoButtons photos={photos} disabled={submitting} />
            <Text
              style={[ui.label, { flex: 1, fontSize: 13, color: colors.muted }]}
            >
              {question.mode === "text"
                ? "Photo of your answer"
                : "Photo of your working"}
            </Text>
          </View>
          <PhotoStrip photos={photos} disabled={submitting} />
        </>
      )}
      <Button
        testID="submit-answer-button"
        onPress={() => void submit()}
        disabled={disabled || !valid || photos.loading}
        busy={submitting}
        style={{ marginTop: 18 }}
      >
        {needsConfidence ? "Choose your confidence" : "Submit answer"}
      </Button>
      {onWrite && (
        <Pressable
          accessibilityRole="button"
          testID="write-to-tutor"
          disabled={submitting}
          onPress={onWrite}
          style={[styles.link, { marginTop: 6 }]}
        >
          <Text style={[ui.label, { fontSize: 14, color: colors.accent }]}>
            {writing ? "Back to the question" : "Write to the tutor"}
          </Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={disabled || submitting}
        onPress={onSkip}
        style={styles.link}
      >
        <Text style={[ui.label, { fontSize: 13, color: colors.muted }]}>
          Skip this question
        </Text>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  link: { minHeight: 44, justifyContent: "center", alignItems: "center" },
  card: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingTop: 20,
    marginTop: 12,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 13,
    minHeight: 52,
  },
  selected: { borderColor: colors.accent, backgroundColor: colors.tint },
  checked: { borderColor: colors.accent, backgroundColor: colors.accent },
  check: {
    width: 22,
    height: 22,
    borderWidth: 1.5,
    borderColor: colors.muted,
    borderRadius: 6,
    justifyContent: "center",
    alignItems: "center",
  },
  freeAnswer: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.surface,
  },
  confidence: {
    flex: 1,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
  },
});
