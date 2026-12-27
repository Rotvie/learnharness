import assert from "node:assert/strict";
import { test } from "node:test";
import { compileExpression } from "./expression";

const at = (source: string, x: number) => compileExpression(source)?.(x);
const near = (source: string, x: number, expected: number) =>
  assert.ok(Math.abs(at(source, x)! - expected) < 1e-9, source);

test("precedence, powers and implied products", () => {
  near("-x^2", 3, -9);
  near("2^x^2", 2, 16);
  near("2x + 3(x-1)", 4, 17);
  near("1 - 6/2/3", 0, 0);
  near("exp(-x^2/2)", 1, Math.exp(-0.5));
  near("x**2", 5, 25);
  near("y = 2^-x", 1, 0.5);
  near("x sin(x)", 2, 2 * Math.sin(2));
});
test("known functions and constants", () => {
  near("relu(x)", -2, 0);
  near("max(0, x)", 3, 3);
  near("sigmoid(x)", 0, 0.5);
  near("2π", 0, 2 * Math.PI);
  near("1/(1+e^(-x))", 0, 0.5);
});
test("anything else is refused, never run", () => {
  for (const source of [
    "",
    "alert(1)",
    "constructor",
    "toString(x)",
    "x.y",
    "x;x",
    "(x",
    "x)",
    "sin x",
    "max(x)",
    "\\frac{1}{2}",
    "x+",
    "(".repeat(150) + "x",
    "x".repeat(400),
  ])
    assert.equal(compileExpression(source), null, source);
});
