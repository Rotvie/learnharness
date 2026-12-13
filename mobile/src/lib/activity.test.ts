import test from "node:test";
import assert from "node:assert/strict";
import { ACTIVITY_INTERVAL, throttleActivity } from "./activity";

test("a burst of touches sends one note per interval", () => {
  let clock = 1_000;
  let sent = 0;
  const touch = throttleActivity(
    () => sent++,
    () => clock,
  );
  touch();
  touch();
  clock += ACTIVITY_INTERVAL - 1;
  touch();
  assert.equal(sent, 1);
  clock += 1;
  touch();
  assert.equal(sent, 2);
});

test("a clock moved backwards does not silence the log", () => {
  let clock = 10_000_000;
  let sent = 0;
  const touch = throttleActivity(
    () => sent++,
    () => clock,
  );
  touch();
  clock = 1_000;
  touch();
  assert.equal(sent, 2);
});
