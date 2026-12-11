/** Below this a column of prose reads one word per line; a table that has to
 * scroll anyway keeps its text columns at least this wide. */
const TEXT_FLOOR = 120;

export interface ColumnSize {
  /** Width of the widest cell with nothing wrapped. */
  natural: number;
  /** Widest piece that cannot wrap: a formula or a long word. */
  unbreakable: number;
}

/** Column widths, sized as a browser sizes an auto-layout table: content
 * width when the table fits, otherwise text columns wrap to fill the
 * available width, and the table is wider than it (the caller scrolls) only
 * when its unbreakable content is. */
export function columnWidths(
  columns: ColumnSize[],
  available: number,
): number[] {
  const natural = columns.map((c) => Math.ceil(c.natural));
  const min = columns.map((c, i) =>
    Math.min(natural[i], Math.ceil(Math.max(c.unbreakable, TEXT_FLOOR))),
  );
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const naturalSum = sum(natural);
  const minSum = sum(min);
  if (naturalSum <= available) return natural;
  if (minSum >= available) return min;
  const share = (available - minSum) / (naturalSum - minSum);
  return natural.map((n, i) => Math.floor(min[i] + (n - min[i]) * share));
}
