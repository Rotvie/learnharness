/** What the tutor is pointing at. The words of the reply are matched with the
 * names a figure can be called by: its label, or its kind and look
 * ("the blue arrow"). A doubtful match points at nothing: lighting up the wrong
 * figure is worse than lighting up none. */
import type { Shape, Tone, Visual } from "./visual";

/** Figures named between two places of the text, by their index. None when it
 * is not clear which: the ones named before go out. */
export interface Mention {
  from: number;
  to: number;
  figures: number[];
}
interface Word {
  /** Lower case and without accents. */
  text: string;
  /** As written: a point P is not the letter p. */
  raw: string;
  from: number;
  to: number;
}

const bare = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Letters and digits part ways, so "2G" and "dos G" read alike. */
const split = (text: string): Word[] =>
  [...text.matchAll(/[\p{L}\p{M}]+|\d+|[-+−=]/gu)].map((match) => ({
    text: bare(match[0]),
    raw: match[0],
    from: match.index,
    to: match.index + match[0].length,
  }));

/** One way of saying each symbol; every other way is read as that one. */
const SPOKEN = new Map(
  Object.entries({
    "+": ["mas", "plus"],
    "−": ["menos", "minus", "-"],
    "=": ["igual", "equals"],
    "0": ["cero", "zero"],
    "1": ["uno", "one"],
    "2": ["dos", "two"],
    "3": ["tres", "three"],
    "4": ["cuatro", "four"],
    "5": ["cinco", "five"],
    "6": ["seis", "six"],
    "7": ["siete", "seven"],
    "8": ["ocho", "eight"],
    "9": ["nueve", "nine"],
  }).flatMap(([sign, ways]) => ways.map((way) => [way, sign] as const)),
);
const same = (word: Word) => SPOKEN.get(word.text) ?? word.text;
/** "v sub uno" is v₁. */
const SILENT = new Set(["sub"]);

/** Alone, these are also ordinary words: "a", "y", "o", "I". */
const COMMON = /^[AEIOUYaeiouy]$/;
/** Also after a kind: "move the point a little", "la flecha o la recta". */
const NEVER = /^[aeouyI]$/;

/** A label as words: "$v_1$" is v 1, "P+Q" is P + Q. Null when it cannot be
 * said by its letters, as a fraction or a long formula. */
function readLabel(label: string): Word[] | null {
  const plain = label
    .replace(/\\(?:vec|hat|bar|mathbf|mathrm|text|boldsymbol)\b/g, " ")
    .replace(/\\([a-zA-Z]+)/g, " $1 ")
    .replace(/-/g, "−")
    .replace(/[$_{}]/g, " ");
  if (/[\^/()\\|]|\b(?:frac|sum|int|sqrt|cdot)\b/.test(plain)) return null;
  const words = split(plain);
  if (!words.length || words.length > 6) return null;
  // A number alone is said for many other reasons.
  if (words.every(({ text }) => /^\d+$/.test(text))) return null;
  return words;
}

/** "cinco mil P", "P más Q" and "k por P" are other things than P. */
const COUNT = /^(?:\d+|cien(?:to)?|mil|hundred|thousand|veces|k|n|times|\+|−)$/;
const JOIN = /^(?:times|\+|−)$/;
/** "k por P" multiplies, "pasa por P" does not. */
const times = (left?: Word, por?: Word, right?: Word) =>
  por?.text === "por" &&
  [left, right].every((word) => word && /^(?:.|\d+)$/u.test(same(word)));
/** "una curva" is any curve, not the one on the board. */
const ANY = /^(?:una?|unos|unas|an?|any|cualquier|cada|every|each)$/;

const KINDS: [Shape["kind"][], RegExp][] = [
  [["arrow"], /^(?:flecha|vector|arrow)(?:e?s)?$/],
  [["line", "segment"], /^(?:rectas?|lineas?|segmentos?|lines?|segments?)$/],
  [["curve", "image"], /^(?:curvas?|parabolas?|curves?)$/],
  [["image", "curve"], /^(?:elipses?|circulos?|ellipses?|circles?)$/],
  [["area"], /^(?:areas?|regiones|region|regions?)$/],
  [["point"], /^(?:puntos?|points?|dots?)$/],
  [["cloud"], /^(?:nubes?|clouds?)$/],
];
const TONES: [Tone, RegExp][] = [
  ["main", /^(?:dorad[oa]s?|amarill[oa]s?|gold|golden|yellow)$/],
  ["second", /^(?:azul|azules|blue)$/],
  ["muted", /^(?:gris|grises|gray|grey)$/],
];
const DASHED = /^(?:puntead[oa]s?|discontinu[oa]s?|dashed|dotted)$/;

/** Words that cannot stand between a noun and its look: another phrase began. */
const BREAK = /[,.;:!?¿¡…\n]/;

/** "la recta punteada azul", "the dashed blue line": a kind and how it looks.
 * The kind alone is not enough, since it is also said of figures in general. */
function described(shapes: Shape[], text: string, words: Word[]): Mention[] {
  return words.flatMap((noun, at) => {
    const kinds = KINDS.find(([, name]) => name.test(noun.text))?.[0];
    if (!kinds) return [];
    const looks: { tone?: Tone; dashed?: true }[] = [];
    let [first, last] = [at, at];
    const look = (word: Word) => {
      const tone = TONES.find(([, name]) => name.test(word.text))?.[0];
      if (tone) return { tone };
      return DASHED.test(word.text) ? { dashed: true as const } : null;
    };
    const follow = (step: 1 | -1) => {
      for (let next = at + step; words[next]; next += step) {
        const [left, right] = step > 0 ? [next - 1, next] : [next, next + 1];
        const found = look(words[next]);
        if (!found || BREAK.test(text.slice(words[left].to, words[right].from)))
          break;
        looks.push(found);
        if (step > 0) last = next;
        else first = next;
      }
    };
    follow(1);
    follow(-1);
    if (!looks.length) return [];
    const figures = shapes.flatMap((shape, index) =>
      kinds.includes(shape.kind) &&
      looks.every(
        ({ tone, dashed }) =>
          (!tone || shape.tone === tone) && (!dashed || shape.dashed),
      )
        ? [index]
        : [],
    );
    // "los puntos azules" may be several; "el punto azul" is one or unclear.
    const several = /s$/.test(noun.text);
    return [
      {
        from: words[first].from,
        to: words[last].to,
        figures: figures.length > 1 && !several ? [] : figures,
      },
    ];
  });
}

/** Every place where the words are said one after the other. */
function said(names: Word[], text: string, words: Word[], figures: number[]) {
  const heard = words.filter((word) => !SILENT.has(word.text));
  const found: Mention[] = [];
  /** P, v₁, P+Q: a symbol, and not a word such as "loss". */
  const isSymbol = names.every(({ raw }) => raw.length === 1 || /\d/.test(raw));
  for (let at = 0; at + names.length <= heard.length; at++) {
    const match = names.every((name, step) => {
      const word = heard[at + step];
      // One letter is a name only with its own capitals.
      if (name.raw.length === 1 && /\p{L}/u.test(name.raw))
        return word.raw === name.raw;
      return same(word) === same(name);
    });
    if (!match) continue;
    const [first, last] = [heard[at], heard[at + names.length - 1]];
    if (/[.;:!?\n]/.test(text.slice(first.from, last.to))) continue;
    if (names.length === 1 && COMMON.test(names[0].raw)) {
      // "el punto A", not "a" or "A ver".
      const before = heard[at - 1];
      if (NEVER.test(names[0].raw)) continue;
      if (!before || !KINDS.some(([, name]) => name.test(before.text)))
        continue;
    }
    const [before, after] = [heard[at - 1], heard[at + names.length]];
    const near = (one: Word | undefined, two: Word | undefined) =>
      !!one && !!two && !BREAK.test(text.slice(one.to, two.from));
    if (near(before, first)) {
      if (names.length === 1 && isSymbol && COUNT.test(same(before))) continue;
      if (isSymbol && times(heard[at - 2], before, first)) continue;
      if (!isSymbol && ANY.test(before.text)) continue;
    }
    // v₂ and "v sub dos" are not v.
    if (isSymbol && /^[\p{No}_^]/u.test(text.slice(last.to))) continue;
    if (isSymbol && near(last, after)) {
      if (SILENT.has(words[words.indexOf(last) + 1].text)) continue;
      if (names.length === 1 && /^\d+$/.test(same(after))) continue;
      if (JOIN.test(same(after))) continue;
      if (times(last, after, heard[at + names.length + 1])) continue;
    }
    found.push({ from: first.from, to: last.to, figures });
  }
  return found;
}

/** Which bar: the drawing goes from top to bottom. */
function barPlaces(count: number, text: string): Mention[] {
  return [
    ...text.matchAll(/\bbarra de (arriba|abajo)\b|\b(top|bottom) bar\b/giu),
  ].map((match) => ({
    from: match.index,
    to: match.index + match[0].length,
    figures: [/arriba|top/i.test(match[0]) ? 0 : count - 1],
  }));
}

/** Everything the text points at in the drawing, in order. `since`: where the
 * drawing appeared, as what was said before it was about something else. */
export function mentions(visual: Visual, text: string, since = 0): Mention[] {
  const words = split(text);
  const labels =
    visual.kind === "plane"
      ? visual.shapes.map(({ label }) => label)
      : visual.kind === "bars"
        ? visual.items.map(({ label }) => label)
        : visual.steps;
  const named = labels.map(readLabel);
  const id = (name: Word[]) => name.map(same).join(" ");
  const uses = named.map((name) => name && id(name));
  const found = [
    ...named.flatMap((name, index) =>
      // Two figures with one name: nobody knows which.
      name
        ? said(
            name,
            text,
            words,
            uses.filter((use) => use === uses[index]).length === 1
              ? [index]
              : [],
          )
        : [],
    ),
    ...(visual.kind === "plane" ? described(visual.shapes, text, words) : []),
    ...(visual.kind === "bars" ? barPlaces(visual.items.length, text) : []),
  ];
  // "P más Q" is the sum, not P and then Q.
  const long = ({ from, to }: Mention) => to - from;
  const kept = found
    .filter(
      (one) =>
        one.from >= since &&
        !found.some(
          (other) =>
            other !== one &&
            other.from <= one.from &&
            other.to >= one.to &&
            long(other) > long(one),
        ),
    )
    .sort((a, b) => a.from - b.from || long(b) - long(a));
  // "P y Q": the second one joins the first instead of putting it out.
  kept.forEach((mention, index) => {
    const before = kept[index - 1];
    if (
      before &&
      mention.figures.length &&
      /^\s*(?:,|,?\s*(?:y|e|and))\s+$/.test(text.slice(before.to, mention.from))
    )
      mention.figures = [...new Set([...before.figures, ...mention.figures])];
  });
  return kept;
}

/** A name that ends its sentence stays lit for about a second and a half. */
const LINGER = 20;

/** The figures to light up when `spoken` characters were said: the last ones
 * named, until their sentence ends. */
export function pointedAt(
  found: Mention[],
  text: string,
  spoken: number,
): number[] {
  const last = found.findLast(({ from }) => from < spoken);
  if (!last) return [];
  const rest = text.slice(last.to, spoken);
  if (rest.length < LINGER) return last.figures;
  // A point inside a number or before a quote does not end the sentence.
  return /[.!?…](?=\s+\S)|\n/.test(rest) ? [] : last.figures;
}
