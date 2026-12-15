import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { ClipboardPasteButton, isPasteButtonAvailable } from "expo-clipboard";
import { useLocalSearchParams } from "expo-router";
import { Camera, Images, X } from "lucide-react-native";
import { useConnection } from "../state/Connection";
import type { Photos } from "../state/usePhotos";
import { colors, ui } from "../theme";
import { IconButton } from "./Controls";

export function PhotoButtons({
  photos,
  disabled,
}: {
  photos: Photos;
  disabled?: boolean;
}) {
  const off = disabled || photos.loading || photos.full;
  return (
    <>
      <IconButton
        icon={Camera}
        label="Take a photo"
        testID="take-photo-button"
        disabled={off}
        onPress={() => void photos.add("camera")}
      />
      <IconButton
        icon={Images}
        label="Choose photos"
        testID="choose-photo-button"
        disabled={off}
        onPress={() => void photos.add("library")}
      />
      {/* The system's own button: it pastes without a permission prompt. */}
      {isPasteButtonAvailable && (
        <View
          testID="paste-photo-button"
          pointerEvents={off ? "none" : "auto"}
          style={{ opacity: off ? 0.3 : 1 }}
        >
          <ClipboardPasteButton
            acceptedContentTypes={["image"]}
            displayMode="iconOnly"
            cornerStyle="capsule"
            backgroundColor={colors.surface}
            foregroundColor={colors.text}
            imageOptions={{ format: "png" }}
            onPress={(pasted) => {
              if (pasted.type === "image") void photos.paste(pasted.data);
            }}
            style={{ width: 44, height: 44 }}
          />
        </View>
      )}
    </>
  );
}

/** Unsent photos: tap to check legibility, X to remove. */
export function PhotoStrip({
  photos,
  disabled,
}: {
  photos: Photos;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!photos.photos.length && !photos.loading && !photos.notice) return null;
  return (
    <View style={{ gap: 8, marginVertical: 8 }}>
      <View style={[ui.row, { flexWrap: "wrap" }]}>
        {photos.photos.map((photo, index) => {
          const uri = `data:${photo.mimeType};base64,${photo.data}`;
          return (
            <View key={index}>
              <Pressable
                accessibilityRole="imagebutton"
                accessibilityLabel={`Preview photo ${index + 1}`}
                onPress={() => setOpen(uri)}
              >
                <Image source={{ uri }} style={styles.thumbnail} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove photo ${index + 1}`}
                disabled={disabled}
                hitSlop={10}
                onPress={() => photos.remove(photo)}
                style={styles.remove}
              >
                <X size={14} color={colors.text} />
              </Pressable>
            </View>
          );
        })}
        {photos.loading && <ActivityIndicator color={colors.muted} />}
      </View>
      {photos.notice && (
        <Text style={[ui.mono, { fontSize: 12, color: colors.error }]}>
          {photos.notice}
        </Text>
      )}
      <Viewer uri={open} onClose={() => setOpen(null)} />
    </View>
  );
}

/** Recently shown images, so scrolling a virtualized list does not refetch. */
const cache = new Map<string, string>();
function remember(key: string, uri: string) {
  cache.set(key, uri);
  if (cache.size > 12) cache.delete(cache.keys().next().value!);
}

/** Submitted images: the snapshot carries keys, the bytes load once shown. */
export function SentImages({ images }: { images?: string[] }) {
  if (!images?.length) return null;
  return (
    <View style={{ gap: 10, marginVertical: 8 }}>
      {images.map((key) => (
        <SentImage key={key} imageKey={key} />
      ))}
    </View>
  );
}
function SentImage({ imageKey }: { imageKey: string }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { request, status } = useConnection();
  const [uri, setUri] = useState(() => cache.get(imageKey) ?? null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (uri || status !== "connected") return;
    let alive = true;
    request<{ mimeType: string; data: string }>(
      "GET",
      `/api/mobile/chats/${encodeURIComponent(id)}/images/${imageKey}`,
    )
      .then((image) => {
        const next = `data:${image.mimeType};base64,${image.data}`;
        remember(imageKey, next);
        if (alive) {
          setUri(next);
          setFailed(false);
        }
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [uri, status, request, id, imageKey]);
  if (!uri)
    return (
      <View style={[styles.sent, styles.placeholder]}>
        {failed ? (
          <Text style={[ui.mono, { fontSize: 12, color: colors.muted }]}>
            Image · view on your computer
          </Text>
        ) : (
          <ActivityIndicator color={colors.muted} />
        )}
      </View>
    );
  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel="Open submitted image"
        onPress={() => setOpen(true)}
      >
        <Image source={{ uri }} resizeMode="contain" style={styles.sent} />
      </Pressable>
      <Viewer uri={open ? uri : null} onClose={() => setOpen(false)} />
    </>
  );
}

function Viewer({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  return (
    <Modal
      visible={!!uri}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      supportedOrientations={["portrait", "landscape"]}
    >
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <ScrollView
          maximumZoomScale={5}
          centerContent
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
        >
          {uri && (
            <Image
              source={{ uri }}
              resizeMode="contain"
              style={{ width, height }}
            />
          )}
        </ScrollView>
        <View style={styles.close}>
          <IconButton icon={X} label="Close image" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  thumbnail: {
    width: 72,
    height: 72,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  remove: {
    position: "absolute",
    top: -6,
    right: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  sent: { width: "100%", height: 240, borderRadius: 8 },
  placeholder: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
  },
  close: { position: "absolute", top: 56, right: 18 },
});
