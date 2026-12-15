import { requireNativeView } from "expo";
import type { ReactNode } from "react";
import type { ViewProps } from "react-native";

/** Wraps a multiline TextInput: pasting an image into it, from the long-press
 * menu or Cmd+V, reports files instead. Pasting text is unchanged. */
export const PasteImages = requireNativeView<
  ViewProps & {
    enabled?: boolean;
    onPasteImages: (event: { nativeEvent: { uris: string[] } }) => void;
    children: ReactNode;
  }
>("PasteImages");
