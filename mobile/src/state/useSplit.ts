import { useWindowDimensions } from "react-native";
import { usePathname } from "expo-router";
import { MAX_COLUMN, SIDEBAR_WIDTH, SPLIT_WIDTH } from "../theme";

/** Whether the session list stands beside the page: an iPad on its side. A
 * live call takes the whole window. */
export function useSplit(): boolean {
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  return width >= SPLIT_WIDTH && pathname !== "/voice/live";
}
/** Readable measure on iPad: about 720pt of text, centred in its page. */
export function useReadingPadding(): number {
  const { width } = useWindowDimensions();
  const page = useSplit() ? width - SIDEBAR_WIDTH : width;
  return Math.max(20, (Math.min(page, MAX_COLUMN) - 720) / 2);
}
