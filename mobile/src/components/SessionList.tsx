import { useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, usePathname } from "expo-router";
import {
  ChevronRight,
  Mic,
  Plus,
  Search,
  Settings2,
} from "lucide-react-native";
import { usePolling } from "../state/usePolling";
import { useConnection } from "../state/Connection";
import {
  useDeletedSessions,
  useDeleteSession,
} from "../state/useDeleteSession";
import {
  continueTarget,
  entryMeta,
  filterSessions,
  voiceEntry,
  type SessionEntry,
  type SessionFilter,
} from "../lib/session-state";
import type { SessionSummary } from "../lib/contracts";
import type { VoiceList } from "../lib/voice";
import { colors, fonts, ui } from "../theme";
import { Button, IconButton, Notice } from "./Controls";
import { ConnectionBanner } from "./ConnectionBanner";

const FILTERS: [SessionFilter, string][] = [
  ["all", "All"],
  ["teach", "Teaching"],
  ["practice", "Practice"],
  ["voice", "Voice"],
];
type Href = Parameters<typeof router.push>[0];

/** Every session, written or spoken, in one list. It is the whole home screen
 * on a phone and, as `sidebar`, stays beside the open page on a wide iPad. */
export function SessionList({ sidebar }: { sidebar?: boolean }) {
  const { computer, status, demo } = useConnection();
  const pathname = usePathname();
  const chats = usePolling<{ chats: SessionSummary[] }>("/api/mobile/chats");
  // An older desktop has no voice, so a failure here only means no talks.
  const voice = usePolling<VoiceList>("/api/mobile/voice");
  /** Only the learner's own pull shows the spinner: it pushes the list down,
   * so the background polling must stay invisible. */
  const [pulled, setPulled] = useState(false);
  const pull = async () => {
    setPulled(true);
    try {
      await Promise.all([chats.refresh(), voice.refresh()]);
    } finally {
      setPulled(false);
    }
  };
  const [picked, setPicked] = useState<SessionFilter>("all");
  const [query, setQuery] = useState("");
  const deleted = useDeletedSessions();
  const deleteSession = useDeleteSession();
  const written = useMemo(
    () => (chats.data?.chats ?? []).filter(({ id }) => !deleted.has(id)),
    [chats.data, deleted],
  );
  const talks = useMemo(
    () => voice.data?.sessions.filter(({ id }) => !deleted.has(id)),
    [voice.data, deleted],
  );
  // Without talks there is no Voice filter to turn off again.
  const filter = picked === "voice" && !talks?.length ? "all" : picked;
  const entries = useMemo(
    () =>
      filterSessions<SessionEntry>(
        [...written, ...(talks ?? []).map(voiceEntry)],
        filter,
        query,
      ),
    [written, talks, filter, query],
  );
  const target = useMemo(() => continueTarget(written), [written]);
  // Beside an open page, choosing another one takes its place.
  const open = (href: Href) =>
    sidebar && pathname !== "/" ? router.replace(href) : router.push(href);
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.heading}>
        <Text
          accessibilityRole="header"
          style={[ui.title, sidebar && styles.sidebarTitle]}
        >
          Sessions
        </Text>
        <View style={[ui.row, { gap: 0 }]}>
          <IconButton
            icon={Settings2}
            label="Settings"
            testID="settings-button"
            onPress={() => open("/settings")}
          />
          <IconButton
            icon={Mic}
            label="Talk with your tutor"
            testID="voice-button"
            onPress={() => open("/voice")}
          />
          <IconButton
            icon={Plus}
            label={demo ? "About example sessions" : "New session"}
            testID="new-session-button"
            onPress={() => open("/new")}
          />
        </View>
      </View>
      <ConnectionBanner />
      {chats.error && <Notice error>{chats.error}</Notice>}
      <FlatList
        testID="sessions-list"
        data={entries}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={pulled}
            onRefresh={() => void pull()}
            tintColor={colors.muted}
          />
        }
        ListHeaderComponent={
          written.length || talks?.length ? (
            <View style={{ gap: 14, paddingBottom: 8 }}>
              {target && (
                <Button
                  testID="continue-session"
                  onPress={() => open(`/session/${target.id}`)}
                >
                  {`Continue ${target.title || "your session"}`}
                </Button>
              )}
              <View style={styles.search}>
                <Search size={17} color={colors.muted} />
                <TextInput
                  testID="session-search"
                  accessibilityLabel="Search sessions"
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search"
                  placeholderTextColor={colors.faint}
                  style={styles.searchInput}
                  returnKeyType="search"
                  autoCorrect={false}
                  clearButtonMode="while-editing"
                />
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.filters}
                contentContainerStyle={styles.filterRow}
              >
                {FILTERS.filter(
                  ([value]) => value !== "voice" || talks?.length,
                ).map(([value, label]) => {
                  const selected = filter === value;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      testID={`filter-${value}`}
                      hitSlop={{ top: 5, bottom: 5 }}
                      onPress={() => setPicked(value)}
                      style={[
                        styles.pill,
                        sidebar && { paddingHorizontal: 10 },
                        selected && styles.selectedPill,
                      ]}
                    >
                      <Text
                        style={[
                          ui.subtitle,
                          selected && { color: colors.accent },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const href: Href =
            item.kind === "voice" ? `/voice/${item.id}` : `/session/${item.id}`;
          const meta = entryMeta(item);
          const current = !!sidebar && pathname === href;
          const title = item.title || "Untitled session";
          const kind = item.kind === "voice" ? "voice" : "text";
          // The example sessions belong to the app.
          const remove = demo
            ? undefined
            : () =>
                deleteSession({ id: item.id, title, kind }, () => {
                  if (current) router.replace("/");
                });
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${title}, ${meta.text}`}
              accessibilityState={{ selected: current }}
              testID={`session-${item.id}`}
              onPress={() => {
                if (!current) open(href);
              }}
              onLongPress={remove}
              accessibilityActions={
                remove && [{ name: "delete", label: "Delete" }]
              }
              onAccessibilityAction={remove}
              style={({ pressed }) => [
                styles.session,
                (pressed || current) && { backgroundColor: colors.tint },
              ]}
            >
              <View style={styles.sessionBody}>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text
                    numberOfLines={2}
                    style={[styles.sessionTitle, sidebar && { fontSize: 16 }]}
                  >
                    {title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      ui.subtitle,
                      meta.waiting && { color: colors.accent },
                    ]}
                  >
                    {meta.text}
                  </Text>
                </View>
                {item.kind === "voice" && (
                  <Mic size={16} color={colors.muted} strokeWidth={1.6} />
                )}
                {!sidebar && <ChevronRight size={18} color={colors.faint} />}
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          query || filter !== "all" ? (
            <Text style={[ui.label, styles.none]}>No sessions found.</Text>
          ) : computer && !demo && !chats.data ? undefined : (
            <View style={styles.empty}>
              <Text style={[ui.title, styles.emptyTitle]}>
                {computer
                  ? "Start your first session"
                  : "Connect your computer"}
              </Text>
              <Text style={[ui.label, styles.emptyText]}>
                {computer
                  ? "Pick it up here or on your computer."
                  : "Your sessions live in LearnHarness on your computer."}
              </Text>
              <Button
                testID="empty-action"
                disabled={!!computer && status !== "connected"}
                onPress={() => open(computer ? "/new" : "/settings")}
              >
                {computer ? "New session" : "Connect a computer"}
              </Button>
            </View>
          )
        }
      />
    </View>
  );
}
const styles = StyleSheet.create({
  heading: {
    paddingLeft: 20,
    paddingRight: 8,
    paddingTop: 10,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sidebarTitle: { fontSize: 22, lineHeight: 28, letterSpacing: -0.4 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: colors.surface,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    fontFamily: fonts.prose,
    color: colors.text,
    fontSize: 16,
  },
  // Edge to edge, so a pill scrolls off the screen and not off a margin.
  filters: { marginHorizontal: -20, flexGrow: 0 },
  filterRow: { gap: 6, paddingHorizontal: 20 },
  pill: {
    paddingHorizontal: 13,
    minHeight: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: "center",
  },
  selectedPill: { backgroundColor: colors.tint, borderColor: colors.tint },
  list: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 40 },
  session: { marginHorizontal: -20, paddingHorizontal: 20 },
  sessionBody: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 68,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sessionTitle: {
    fontFamily: fonts.prose,
    fontSize: 18,
    lineHeight: 23,
    color: colors.text,
  },
  none: { color: colors.muted, textAlign: "center", marginTop: 40 },
  empty: {
    paddingTop: 90,
    gap: 12,
    width: "100%",
    maxWidth: 360,
    alignSelf: "center",
  },
  emptyTitle: { fontSize: 24, lineHeight: 30, textAlign: "center" },
  emptyText: { color: colors.muted, textAlign: "center", marginBottom: 14 },
});
