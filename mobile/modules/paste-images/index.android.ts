import type { ComponentProps } from "react";
import type { PasteImages as ApplePasteImages } from "./index";

/** The native view exists only on Apple platforms. Here the field keeps its
 * ordinary text paste; photos come from the camera and library buttons. */
export function PasteImages({
  children,
}: ComponentProps<typeof ApplePasteImages>) {
  return children;
}
