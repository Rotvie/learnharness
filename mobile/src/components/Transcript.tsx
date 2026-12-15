import { StyleSheet, Text, View } from "react-native";
import type { MobileMessage, MessagePart } from "../lib/contracts";
import { colors, fonts, ui } from "../theme";
import { SentImages } from "./Photos";
import { CompactProse, Prose } from "./Prose";

export function TranscriptMessage({ message }: { message: MobileMessage }) {
  return (
    <View style={message.role === "user" ? styles.user : styles.assistant}>
      <Text style={[ui.subtitle, { fontSize: 10, marginBottom: 7 }]}>
        {message.role === "user" ? "YOU" : "LEARNHARNESS"}
      </Text>
      {message.parts.map((part, index) => (
        <Part key={index} part={part} />
      ))}
    </View>
  );
}
/** One assistant part, so long transcripts can be virtualized part by part. */
export function AssistantPart({
  part,
  first,
  last,
}: {
  part: MessagePart;
  first: boolean;
  last: boolean;
}) {
  return (
    <View style={last ? styles.assistant : undefined}>
      {first && (
        <Text style={[ui.subtitle, { fontSize: 10, marginBottom: 7 }]}>
          LEARNHARNESS
        </Text>
      )}
      <Part part={part} />
    </View>
  );
}

function Part({ part }: { part: MessagePart }) {
  if (part.type === "text") return <Prose text={part.text} />;
  if (part.type === "images") return <SentImages images={part.images} />;
  if (part.type === "notice")
    return (
      <Text
        style={[
          ui.mono,
          { fontSize: 12, color: colors.muted, marginVertical: 8 },
        ]}
      >
        {part.text}
      </Text>
    );
  if (part.type === "artifact")
    return (
      <View style={styles.card}>
        <Text style={ui.mono}>{part.title}</Text>
        <Text
          style={[
            ui.prose,
            { fontSize: 15, color: colors.muted, marginTop: 6 },
          ]}
        >
          Open this artifact on your computer.
        </Text>
      </View>
    );
  if (part.type === "problem")
    return (
      <View style={styles.card}>
        <Text style={ui.subtitle}>PRACTICE</Text>
        <Prose text={part.statement} />
      </View>
    );
  if (part.type === "reveal")
    return (
      <View style={styles.card}>
        <Text style={ui.subtitle}>MODEL SOLUTION</Text>
        <Prose text={part.solution} />
        {part.feedback && <Prose text={part.feedback} />}
      </View>
    );
  if (part.type === "question-result") return <AnsweredCard part={part} />;
  return null;
}
const styles = StyleSheet.create({
  user: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 17,
    paddingTop: 15,
    paddingBottom: 8,
    marginTop: 16,
    marginBottom: 28,
    backgroundColor: colors.surface,
  },
  assistant: { marginBottom: 26 },
  chip: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 5,
    overflow: "hidden",
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  letter: {
    width: 12,
    textAlign: "center",
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.faint,
  },
  mark: { width: 16, textAlign: "center", fontSize: 18, fontWeight: "700" },
  rail: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    overflow: "hidden",
  },
  fill: { height: 4, borderRadius: 2 },
  thinking: {
    marginTop: 14,
    borderLeftWidth: 3,
    borderColor: colors.border,
    paddingLeft: 12,
    gap: 4,
  },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 15,
    marginVertical: 12,
    backgroundColor: colors.surface,
  },
});

type Answered = Extract<MessagePart, { type: "question-result" }>;

/** Mirrors the desktop's answered card: every option with its letter, the
 * answer key in green, a wrong pick in red, then confidence and thinking. */
function AnsweredCard({ part }: { part: Answered }) {
  const verdict =
    part.correct === undefined
      ? null
      : part.correct
        ? { text: "Correct", color: colors.success }
        : { text: "Incorrect", color: colors.error };
  const picked = part.options?.some((o) => o.selected);
  return (
    <View style={styles.card}>
      <View style={[ui.row, { marginBottom: 6 }]}>
        <Text style={ui.subtitle}>{part.label ?? "Your answer"}</Text>
        {verdict && (
          <Text
            style={[
              ui.subtitle,
              styles.chip,
              { color: verdict.color, backgroundColor: verdict.color + "1f" },
            ]}
          >
            {verdict.text}
          </Text>
        )}
      </View>
      <Prose text={part.question} />
      {part.options ? (
        <View style={{ gap: 8, marginTop: 6 }}>
          {part.options.map((option, i) => (
            <AnsweredOption key={i} option={option} />
          ))}
        </View>
      ) : null}
      {(!part.options || !picked) && part.answer ? (
        <CompactProse text={part.answer} fontSize={17} color={colors.muted} />
      ) : null}
      <SentImages images={part.images} />
      {part.confidence !== undefined && (
        <View style={[ui.row, { marginTop: 14 }]}>
          <View style={styles.rail}>
            <View
              style={[
                styles.fill,
                {
                  width: `${Math.max(0, Math.min(100, part.confidence))}%`,
                  backgroundColor: verdict?.color ?? colors.text,
                },
              ]}
            />
          </View>
          <Text style={[ui.mono, { color: colors.muted, fontSize: 12 }]}>
            {part.confidence}%
          </Text>
        </View>
      )}
      {part.thinking || part.thinkingImages?.length ? (
        <View style={styles.thinking}>
          <Text style={ui.subtitle}>Your thinking</Text>
          {part.thinking ? (
            <CompactProse
              text={part.thinking}
              fontSize={16}
              color={colors.muted}
            />
          ) : null}
          <SentImages images={part.thinkingImages} />
        </View>
      ) : null}
      {part.explanation && (
        <View
          style={{
            borderTopWidth: 1,
            borderColor: colors.border,
            paddingTop: 10,
            marginTop: 14,
          }}
        >
          <Prose text={part.explanation} />
        </View>
      )}
    </View>
  );
}

function AnsweredOption({
  option,
}: {
  option: NonNullable<Answered["options"]>[number];
}) {
  const { selected, correct } = option;
  const quiz = correct !== undefined;
  const tone = !quiz
    ? selected
      ? { border: colors.text, background: colors.text + "14" }
      : null
    : // The desktop's border-*/60 + bg-*/10, and border-success/40 for the key.
      selected && correct
      ? { border: colors.success + "99", background: colors.success + "1a" }
      : selected
        ? { border: colors.error + "99", background: colors.error + "1a" }
        : correct
          ? { border: colors.success + "66", background: "transparent" }
          : null;
  const mark = quiz && (selected || correct) ? (correct ? "✓" : "✗") : null;
  return (
    <View
      style={[
        styles.option,
        tone && { borderColor: tone.border, backgroundColor: tone.background },
      ]}
      accessibilityLabel={[
        option.letter,
        selected ? "your answer" : null,
        quiz ? (correct ? "correct" : "incorrect") : null,
      ]
        .filter(Boolean)
        .join(", ")}
    >
      {option.letter && <Text style={styles.letter}>{option.letter}</Text>}
      {quiz && (
        <Text
          style={[
            styles.mark,
            { color: correct ? colors.success : colors.error },
          ]}
        >
          {mark ?? " "}
        </Text>
      )}
      <View style={{ flex: 1 }}>
        <CompactProse
          text={option.label}
          fontSize={17}
          color={selected || correct ? colors.text : colors.muted}
        />
      </View>
    </View>
  );
}
