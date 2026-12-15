import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import { ScrollView, View } from "react-native";
import { columnWidths } from "../lib/table-layout";
import { colors } from "../theme";
import { MathWidth } from "./Math";

/** Horizontal padding and column rule of a cell. */
export const CELL_EXTRA = 2 * 5 + 1;

type ViewElement = ComponentRef<typeof View>;
type Table = {
  widths: number[] | null;
  register: (key: string, column: number, view: ViewElement | null) => void;
};
const TableContext = createContext<Table | null>(null);

/** A markdown table whose columns are sized by their content, which React
 * Native has no layout for: cells first lay out at their natural width, are
 * measured, and then share one width per column. Wider than the screen, the
 * whole table scrolls sideways. */
export function MathTable({
  unbreakable,
  children,
}: {
  /** Per column, the widest content that cannot wrap, cell padding included. */
  unbreakable: number[];
  children: ReactNode;
}) {
  const frame = useRef<ViewElement>(null);
  const cells = useRef(new Map<string, { column: number; view: ViewElement }>());
  const [available, setAvailable] = useState<number | null>(null);
  const [natural, setNatural] = useState<number[] | null>(null);

  const register = useCallback<Table["register"]>((key, column, view) => {
    if (view) cells.current.set(key, { column, view });
    else cells.current.delete(key);
  }, []);

  // Before the first paint, so the unaligned layout is never seen. The natural
  // widths stay valid when the screen rotates; only `available` changes.
  useLayoutEffect(() => {
    frame.current?.measure((_x, _y, width) => setAvailable(width));
    const widest: number[] = [];
    let pending = cells.current.size;
    for (const { column, view } of cells.current.values())
      view.measure((_x, _y, width) => {
        widest[column] = Math.max(widest[column] ?? 0, width);
        if (--pending === 0) setNatural(widest);
      });
  }, []);

  const table = useMemo<Table>(
    () => ({
      register,
      widths:
        natural && available
          ? columnWidths(
              natural.map((width, i) => ({
                natural: width,
                unbreakable: unbreakable[i] ?? 0,
              })),
              available - 2, // the table's own border
            )
          : null,
    }),
    [register, natural, available, unbreakable],
  );

  return (
    <View
      ref={frame}
      style={{ width: "100%", marginVertical: 8 }}
      onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}
    >
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="always" // Leave taps to the option around it.
        alwaysBounceHorizontal={false}
        showsHorizontalScrollIndicator={false}
      >
        <View
          style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 3 }}
        >
          <TableContext.Provider value={table}>
            <MathWidth.Provider value={Infinity}>
              {children}
            </MathWidth.Provider>
          </TableContext.Provider>
        </View>
      </ScrollView>
    </View>
  );
}

export function MathCell({
  id,
  column,
  children,
}: {
  id: string;
  column: number;
  children: ReactNode;
}) {
  const table = useContext(TableContext);
  const register = table?.register;
  const ref = useCallback(
    (view: ViewElement | null) => register?.(id, column, view),
    [register, id, column],
  );
  return (
    <View
      ref={ref}
      collapsable={false}
      style={{
        flexShrink: 0,
        width: table?.widths?.[column],
        padding: 5,
        borderColor: colors.border,
        borderLeftWidth: column > 0 ? 1 : 0,
      }}
    >
      {children}
    </View>
  );
}
