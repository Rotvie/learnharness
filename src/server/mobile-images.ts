/** Learner images on the mobile wire. Snapshots are polled every few seconds,
 * so they only name an image; its bytes travel once, on request. */
import { createHash } from "node:crypto";
import type { ImageContent } from "@earendil-works/pi-ai";
import type { LhMessage } from "../core/native-messages.ts";
import { validatePluginSubmissionImageArray } from "../core/plugin-submissions.ts";
import { projectView } from "../core/view.ts";

/** Matches the phone's own limit (mobile/src/lib/photos.ts). */
export const MAX_MOBILE_IMAGES = 3;

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" ? value as Record<string, unknown> : {};
const isImage = (value: unknown): value is ImageContent => object(value).type === "image" && typeof object(value).data === "string" && typeof object(value).mimeType === "string";
const list = (value: unknown): ImageContent[] => Array.isArray(value) ? value.filter(isImage) : [];

/** Content-addressed: stable across polls, compaction and restarts. */
export const mobileImageKey = (image: ImageContent): string => createHash("sha256").update(image.mimeType).update("\0").update(image.data).digest("hex").slice(0, 32);
export const mobileImageKeys = (images: unknown): string[] => list(images).map(mobileImageKey);

/** Only images the learner submitted and the phone's transcript names:
 * messages, practice thinking and native answers. Never tool or file images. */
export function findMobileImage(messages: readonly LhMessage[], key: string): { mimeType: string; data: string } | null {
	for (const message of projectView(messages)) {
		for (const part of message.parts) {
			const channels = object(object(part.output).images);
			const images = message.role === "user"
				? [...(isImage(part) ? [part] : []), ...(part.type === "data-practice-thinking" ? list(object(part.data).images) : [])]
				: [...list(channels.answer), ...list(channels.thinking), ...list(channels.readingThinking)];
			const found = images.find(image => mobileImageKey(image) === key);
			if (found) return { mimeType: found.mimeType, data: found.data };
		}
	}
	return null;
}

/** Structural checks only; the chat handler decodes and resizes the bytes. */
export function parseMobileImages(value: unknown): ImageContent[] {
	if (value === undefined) return [];
	const images = validatePluginSubmissionImageArray(value);
	if (images.length > MAX_MOBILE_IMAGES) throw new Error(`Send at most ${MAX_MOBILE_IMAGES} photos at a time.`);
	return images;
}
