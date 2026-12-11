import { test } from "node:test";
import assert from "node:assert/strict";
import { fitMath } from "./math";
import { columnWidths } from "./table-layout";

const formula = (width: number) => ({ natural: width, unbreakable: width });
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

test("a table that fits hugs its content", () => {
  assert.deepEqual(columnWidths([formula(80), formula(60.2)], 350), [80, 61]);
});

test("formula columns keep their full width and overflow", () => {
  assert.deepEqual(
    columnWidths([formula(332), formula(175), formula(110)], 350),
    [332, 175, 110],
  );
});

test("text columns wrap to fill the available width", () => {
  const widths = columnWidths(
    [formula(100), { natural: 600, unbreakable: 70 }],
    350,
  );
  assert.equal(widths[0], 100);
  assert.ok(sum(widths) <= 350 && sum(widths) >= 348);
});

test("a wider screen gives the same table more room", () => {
  const columns = [formula(332), formula(175), formula(110)];
  assert.ok(sum(columnWidths(columns, 350)) > 350);
  assert.ok(sum(columnWidths(columns, 836)) <= 836);
});

test("a wide formula shrinks to 70% and then scrolls", () => {
  assert.deepEqual(fitMath(200, 244), { scale: 1, scroll: false });
  assert.deepEqual(fitMath(305, 244), { scale: 0.8, scroll: false });
  assert.deepEqual(fitMath(400, 244), { scale: 0.7, scroll: true });
});
