import { useCallback, useState } from "react";
import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { fitPhoto, MAX_PHOTOS, resizeTo, type Photo } from "../lib/photos";
import { useStored } from "./useStored";

const NONE: Photo[] = [];

/** Re-encoding also drops the location and other metadata of the original. */
async function prepare(uri: string): Promise<Photo> {
  // Measured here: a pasted image reports points, not pixels.
  const original = await ImageManipulator.manipulate(uri).renderAsync();
  return fitPhoto(async (edge, compress) => {
    const context = ImageManipulator.manipulate(original);
    const size = resizeTo(original.width, original.height, edge);
    if (size) context.resize({ width: null, height: null, ...size });
    const image = await context.renderAsync();
    const saved = await image.saveAsync({
      format: SaveFormat.JPEG,
      compress,
      base64: true,
    });
    return saved.base64 ?? "";
  });
}

/** Unsent photos stay on this device, beside the field they belong to, until
 * they are sent or their session is deleted. */
export function usePhotos(scope: string, persistent = true) {
  const { value: photos, change: setPhotos } = useStored(
    `${scope}.photos`,
    NONE,
    persistent,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = async (pick: () => Promise<string[]>) => {
    if (loading) return;
    setNotice(null);
    setLoading(true);
    try {
      for (const uri of await pick()) {
        const photo = await prepare(uri);
        setPhotos((current) => [...current, photo].slice(0, MAX_PHOTOS));
      }
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Could not add the photo.",
      );
    } finally {
      setLoading(false);
    }
  };
  const add = (source: "camera" | "library") =>
    load(async () => {
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted)
          throw new Error(
            `Allow camera access in ${Platform.OS === "ios" ? "iOS " : ""}Settings to take a photo.`,
          );
      }
      const room = MAX_PHOTOS - photos.length;
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"] })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ["images"],
              allowsMultipleSelection: room > 1,
              selectionLimit: room,
              orderedSelection: true,
            });
      return (result.assets ?? []).slice(0, room).map((asset) => asset.uri);
    });
  /** Files written by the paste-images module. */
  const paste = (uris: string[]) =>
    load(async () => {
      const room = MAX_PHOTOS - photos.length;
      if (!uris.length) throw new Error("Could not read the pasted image.");
      if (!room)
        throw new Error(`Send at most ${MAX_PHOTOS} photos at a time.`);
      return uris.slice(0, room);
    });
  const remove = useCallback(
    (photo: Photo) =>
      setPhotos((current) => current.filter((item) => item !== photo)),
    [setPhotos],
  );
  /** Keeps anything added after the accepted submission was captured. */
  const clearSent = useCallback(
    (sent: Photo[]) =>
      setPhotos((current) => current.filter((item) => !sent.includes(item))),
    [setPhotos],
  );
  return {
    photos,
    notice,
    loading,
    full: photos.length >= MAX_PHOTOS,
    add,
    paste,
    remove,
    clearSent,
  };
}
export type Photos = ReturnType<typeof usePhotos>;
