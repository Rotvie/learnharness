/** A photo ready to send: the desktop's native image block. */
export interface Photo {
  type: "image";
  mimeType: "image/jpeg";
  data: string;
}

/** Matches the desktop's own limit (src/server/mobile-images.ts). */
export const MAX_PHOTOS = 3;
/** Base64 characters per photo. Three of them, encrypted and encoded again,
 * still fit one gateway frame (MAX_FRAME in electron/mobile/gateway.cjs). */
export const MAX_PHOTO_CHARS = 430_000;

/** Best first: handwriting survives compression better than shrinking. */
const ATTEMPTS = [
  { edge: 1600, compress: 0.75 },
  { edge: 1600, compress: 0.55 },
  { edge: 1600, compress: 0.4 },
  { edge: 1280, compress: 0.4 },
  { edge: 1024, compress: 0.35 },
] as const;

/** The longest side is capped; a smaller photo is never enlarged. */
export function resizeTo(
  width: number,
  height: number,
  edge: number,
): { width: number } | { height: number } | null {
  if (Math.max(width, height) <= edge) return null;
  return width >= height ? { width: edge } : { height: edge };
}

export async function fitPhoto(
  encode: (edge: number, compress: number) => Promise<string>,
): Promise<Photo> {
  for (const { edge, compress } of ATTEMPTS) {
    const data = await encode(edge, compress);
    if (data && data.length <= MAX_PHOTO_CHARS)
      return { type: "image", mimeType: "image/jpeg", data };
  }
  throw new Error("This photo is too detailed to send. Crop it and try again.");
}
