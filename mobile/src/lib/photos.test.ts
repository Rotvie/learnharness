import assert from "node:assert/strict";
import { test } from "node:test";
import { fitPhoto, MAX_PHOTO_CHARS, MAX_PHOTOS, resizeTo } from "./photos";

test("caps the longest side without enlarging", () => {
  assert.deepEqual(resizeTo(4032, 3024, 1600), { width: 1600 });
  assert.deepEqual(resizeTo(3024, 4032, 1600), { height: 1600 });
  assert.equal(resizeTo(800, 600, 1600), null);
});
test("keeps the best quality that fits and refuses what never does", async () => {
  const tried: number[] = [];
  const photo = await fitPhoto(async (edge, compress) => {
    tried.push(compress);
    return "a".repeat(compress > 0.6 ? MAX_PHOTO_CHARS + 4 : 400);
  });
  assert.deepEqual(tried, [0.75, 0.55]);
  assert.equal(photo.data.length, 400);
  await assert.rejects(
    fitPhoto(async () => "a".repeat(MAX_PHOTO_CHARS + 4)),
    /too detailed/,
  );
});
test("a full set of photos fits one gateway frame", () => {
  const plain = MAX_PHOTOS * MAX_PHOTO_CHARS + 100_000;
  assert.ok((plain * 4) / 3 + 200 < 2_000_000);
});
