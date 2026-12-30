/** Words on screen in step with the voice. ElevenLabs sends, with each piece
 * of audio, when every character is said. Pieces arrive faster than they are
 * heard, so they are queued on one clock. If a call brings no timing, the
 * words advance at the voice's usual pace instead. */

/** Letters per second of the tutor's voice, when nothing better is known. */
export const PACE = 14;
/** From the data arriving to its sound leaving the speaker. */
const DELAY_MS = 200;

export interface Timing {
  chars: string[];
  char_start_times_ms: number[];
  char_durations_ms: number[];
}
interface Speech {
  /** When each letter is said, on the phone's clock. */
  letters: number[];
  start: number;
  /** End of everything received so far. */
  end: number;
  /** An expression mark such as [warm] left open by the last piece. */
  mark: boolean;
  /** The learner spoke over it. */
  cut?: true;
  /** The call brings no timing: how much was said is only a guess. */
  untimed?: true;
}
export interface Captions {
  speeches: Map<number, Speech>;
}
export const newCaptions = (): Captions => ({ speeches: new Map() });

const LETTER = /[\p{L}\p{N}]/u;
const KEPT = 4;

/** Adds one piece of audio to the reply `event`. */
export function hear(
  captions: Captions,
  event: number,
  timing: Timing | undefined,
  now: number,
): void {
  if (!timing?.chars.length) return;
  let speech = captions.speeches.get(event);
  // Late audio of a reply that was interrupted is never played.
  if (speech?.cut) return;
  if (!speech) {
    // A reply never overlaps the one before it.
    const busy = Math.max(
      0,
      ...[...captions.speeches.values()].map(({ end }) => end),
    );
    const start = Math.max(now + DELAY_MS, busy);
    speech = { letters: [], start, end: start, mark: false };
    captions.speeches.set(event, speech);
    if (captions.speeches.size > KEPT)
      captions.speeches.delete(captions.speeches.keys().next().value!);
  }
  // The network fell behind the voice: what comes now has not been heard yet.
  const from = speech.end < now ? now + DELAY_MS : speech.end;
  let end = from;
  timing.chars.forEach((char, index) => {
    const at = from + (timing.char_start_times_ms[index] ?? 0);
    end = Math.max(end, at + (timing.char_durations_ms[index] ?? 0));
    if (char === "[") speech.mark = true;
    else if (char === "]") speech.mark = false;
    else if (!speech.mark && LETTER.test(char)) speech.letters.push(at);
  });
  speech.end = end;
}

/** The learner spoke over the tutor: nothing more of it will be heard. */
export function hush(captions: Captions, now: number, event?: number): void {
  // Written, and interrupted before any of its sound came, unless this call
  // brings no timing at all.
  const timed = [...captions.speeches.values()].some(({ untimed }) => !untimed);
  if (event !== undefined && !captions.speeches.has(event))
    captions.speeches.set(event, {
      letters: [],
      start: now,
      end: now,
      mark: false,
      ...(timed ? {} : { untimed: true }),
    });
  for (const speech of captions.speeches.values()) {
    speech.letters = speech.letters.filter((at) => at <= now);
    speech.end = Math.min(speech.end, now);
    speech.cut = true;
  }
}
export const wasCut = (captions: Captions, event: number): boolean =>
  !!captions.speeches.get(event)?.cut;

/** How many letters of the reply were said by now. Null: no timing for it. */
export function lettersSaid(
  captions: Captions,
  event: number,
  now: number,
): number | null {
  const speech = captions.speeches.get(event);
  if (!speech || speech.untimed) return null;
  let count = 0;
  while (count < speech.letters.length && speech.letters[count] <= now) count++;
  return count;
}

/** A drawing comes a moment before its words. */
const LEAD_LETTERS = 5;
/** Text arrives before its sound; without sound by then, there is no timing. */
const NO_TIMING_MS = 1500;
/** Whether the voice got to a place of the reply, after `letters` letters. The
 * reply is written much faster than it is said. `asked`: when it was written. */
export function voiceReached(
  captions: Captions,
  { event, letters, asked }: { event: number; letters: number; asked: number },
  now: number,
): boolean {
  if (letters <= LEAD_LETTERS) return true;
  const speech = captions.speeches.get(event);
  if (!speech) return now - asked > NO_TIMING_MS;
  return (
    speech.end < now - NO_TIMING_MS ||
    lettersSaid(captions, event, now)! >= letters - LEAD_LETTERS
  );
}

/** Where in the text its first `letters` letters end, at a word's end: a word
 * lights up as it starts. */
export function spokenUntil(text: string, letters: number): number {
  if (letters <= 0) return 0;
  let seen = 0;
  let at = 0;
  for (const char of text) {
    if (LETTER.test(char)) {
      if (seen === letters) break;
      seen++;
    }
    at += char.length;
  }
  while (at < text.length && !/\s/.test(text[at])) at++;
  return at;
}
/** Where the last letter said ends: nothing after it was heard yet. */
export function heardUntil(text: string, letters: number): number {
  if (letters <= 0) return 0;
  let left = letters;
  for (const { index, 0: char } of text.matchAll(/[\p{L}\p{N}]/gu))
    if (--left === 0) return index + char.length;
  return text.length;
}
export const letterCount = (text: string) =>
  [...text].filter((char) => LETTER.test(char)).length;

/** "vs. PCA" and "U.S. average" go on: the full stop ends no sentence. */
const SHORTENED =
  /(?:^|[\s(])(?:ej|e\.g|i\.e|vs|aprox|fig|eq|ec|dr|dra|sr|sra|mr|mrs|ms|prof|(?:\p{L}\.)+\p{L})\.$/iu;
/** Where each sentence ends, its closing marks included. */
const sentenceEnds = (source: string): number[] =>
  [...source.matchAll(/[.!?…]+["'»”’)]*(?=\s)|\n+/g)]
    .map((match) => match.index! + match[0].length)
    .filter(
      (end) =>
        !/^\s*\p{Ll}/u.test(source.slice(end)) &&
        !SHORTENED.test(source.slice(Math.max(0, end - 10), end)),
    );

const LONG = 150;
/** Splits a reply into what fits on screen at once: whole sentences, and long
 * ones at a comma. Each part knows where it starts in the text. */
export function phrases(source: string): { from: number; text: string }[] {
  const parts: { from: number; text: string }[] = [];
  const add = (from: number, to: number) => {
    const text = source.slice(from, to);
    const last = parts.at(-1);
    // Very short sentences ("Exacto.") stay with the next one.
    if (last && (!text.trim() || last.text.trim().length < 24))
      last.text += text;
    else parts.push({ from, text });
  };
  let from = 0;
  for (const to of sentenceEnds(source)) {
    split(from, to);
    from = to;
  }
  split(from, source.length);
  return parts;

  function split(start: number, end: number) {
    while (end - start > LONG) {
      const piece = source.slice(start, end);
      // The comma nearest the middle, so no piece is left with two words.
      const cuts = [...piece.matchAll(/[,;:](?=\s)/g)]
        .map((match) => match.index! + 1)
        .filter((cut) => cut > 40 && cut < piece.length - 40 && cut <= LONG);
      if (!cuts.length) break;
      const middle = Math.min(LONG, piece.length / 2);
      const cut = cuts.reduce((best, next) =>
        Math.abs(next - middle) < Math.abs(best - middle) ? next : best,
      );
      add(start, start + cut);
      start += cut;
    }
    add(start, end);
  }
}

/** A longer question is read in parts, like any other sentence. */
const QUESTION = 220;
const PREMISE = 96;
/** The question that closes a reply, whole, and the sentence it rests on. */
export function closing(
  text: string,
): { from: number; question: string; premise: string } | null {
  const end = text.trimEnd();
  if (!/\?["'»”’)]*$/.test(end)) return null;
  // In Spanish the opening mark says where the question is still going on.
  const opened = end.lastIndexOf("¿");
  const starts = [
    0,
    ...sentenceEnds(end).map(
      (to) => to + (end.slice(to).length - end.slice(to).trimStart().length),
    ),
  ].filter((start) => start < end.length && (opened < 0 || start <= opened));
  const from = starts.at(-1)!;
  const question = end.slice(from);
  if (question.length > QUESTION) return null;
  const before = end.slice(starts.at(-2) ?? from, from).trim();
  // "Exacto." is not what the question rests on.
  if (before.length < 24) return { from, question, premise: "" };
  // Its end is what the question leans on. Two lines on a phone.
  const premise =
    before.length <= PREMISE
      ? before
      : `…${before.slice(-PREMISE).replace(/^\S*\s/, "")}`;
  return { from, question, premise };
}

/** What to show of a reply when `spoken` characters of it were said. */
export function phraseAt(
  text: string,
  spoken: number,
  /** Nothing more of it will come: only then is its last question the end. */
  whole = true,
): { said: string; coming: string; premise?: string } {
  const last = whole ? closing(text) : null;
  if (last && spoken > last.from) {
    const said = Math.min(last.question.length, spoken - last.from);
    return {
      said: last.question.slice(0, said),
      coming: last.question.slice(said),
      ...(last.premise ? { premise: last.premise } : {}),
    };
  }
  const parts = phrases(text);
  const index = Math.max(
    0,
    parts.findLastIndex((part) => part.from < Math.max(1, spoken)),
  );
  const part = parts[index] ?? { from: 0, text };
  // Leading blanks belong to the sentence before.
  const lead = part.text.length - part.text.trimStart().length;
  const shown = part.text.trim();
  const said = Math.min(shown.length, Math.max(0, spoken - part.from - lead));
  return { said: shown.slice(0, said), coming: shown.slice(said) };
}

/** The same for a reply the learner may have spoken over: what was not heard by
 * then is not shown, not even dim, however long it has been quiet. */
export function captionAt(
  text: string,
  shown: number,
  spoken: number,
  cut: boolean,
  whole = true,
): ReturnType<typeof phraseAt> {
  return cut
    ? { ...phraseAt(text, spoken, whole), coming: "" }
    : phraseAt(text, shown, whole);
}
