/** Reads a formula in x, such as "exp(-x^2/2)", into a function. The tutor
 * writes these, so nothing is evaluated as code: only numbers, x, the names
 * below and + - * / ^ are understood. Anything else is null. */
type Fn = (x: number) => number;
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };
const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  tanh: Math.tanh,
  exp: Math.exp,
  log: Math.log,
  ln: Math.log,
  log2: Math.log2,
  sqrt: Math.sqrt,
  abs: Math.abs,
  sign: Math.sign,
  relu: (x) => Math.max(0, x),
  sigmoid: (x) => 1 / (1 + Math.exp(-x)),
  min: Math.min,
  max: Math.max,
};
const TWO_ARGUMENTS = new Set(["min", "max"]);
const TOKEN = /\s*(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z][a-z0-9]*|[-+*/^(),])/iy;
const MAX_LENGTH = 200;
const MAX_DEPTH = 40;

export function compileExpression(source: string): Fn | null {
  const text = source
    .replace(/^\s*(?:y|f\s*\(\s*x\s*\))\s*=/i, "")
    .replace(/\*\*/g, "^")
    .replace(/[·×]/g, "*")
    .replace(/−/g, "-")
    .replace(/π/g, "pi")
    .trim();
  if (!text || text.length > MAX_LENGTH) return null;
  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  let at = 0;
  while (at < text.length) {
    const match = TOKEN.exec(text);
    if (!match) return null;
    tokens.push(match[1].toLowerCase());
    at = TOKEN.lastIndex;
  }
  let next = 0;
  let depth = 0;
  const fail = (): never => {
    throw new Error("Not a formula in x");
  };
  const expect = (token: string) => {
    if (tokens[next++] !== token) fail();
  };
  const sum = (): Fn => {
    if (++depth > MAX_DEPTH) fail();
    let left = product();
    while (tokens[next] === "+" || tokens[next] === "-") {
      const [a, sign] = [left, tokens[next++] === "+" ? 1 : -1];
      const b = product();
      left = (x) => a(x) + sign * b(x);
    }
    depth--;
    return left;
  };
  const product = (): Fn => {
    let left = signed();
    for (;;) {
      const a = left;
      const token = tokens[next];
      if (token === "*" || token === "/") {
        next++;
        const b = signed();
        left = token === "*" ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
      } else if (token !== undefined && /^[a-z(\d.]/.test(token)) {
        const b = power(); // 2x, 3(x+1)
        left = (x) => a(x) * b(x);
      } else return left;
    }
  };
  const signed = (): Fn => {
    if (tokens[next] === "-" || tokens[next] === "+") {
      if (++depth > MAX_DEPTH) fail();
      const sign = tokens[next++] === "-" ? -1 : 1;
      const value = signed();
      depth--;
      return (x) => sign * value(x);
    }
    return power();
  };
  // Binds tighter than a leading minus and to the right: -x^2, 2^x^2.
  const power = (): Fn => {
    const base = atom();
    if (tokens[next] !== "^") return base;
    next++;
    const exponent = signed();
    return (x) => Math.pow(base(x), exponent(x));
  };
  const atom = (): Fn => {
    const token = tokens[next++];
    if (token === undefined) return fail();
    if (token === "(") {
      const inner = sum();
      expect(")");
      return inner;
    }
    if (/^[\d.]/.test(token)) {
      const value = Number(token);
      return () => value;
    }
    if (token === "x") return (x) => x;
    if (Object.hasOwn(CONSTANTS, token)) return () => CONSTANTS[token];
    if (!Object.hasOwn(FUNCTIONS, token)) return fail();
    const call = FUNCTIONS[token];
    expect("(");
    const first = sum();
    if (!TWO_ARGUMENTS.has(token)) {
      expect(")");
      return (x) => call(first(x));
    }
    expect(",");
    const second = sum();
    expect(")");
    return (x) => call(first(x), second(x));
  };
  try {
    const result = sum();
    return next === tokens.length ? result : null;
  } catch {
    return null;
  }
}
