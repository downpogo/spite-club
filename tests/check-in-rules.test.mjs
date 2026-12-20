import assert from "node:assert/strict";
import { test } from "node:test";
import { runnerImport } from "vite";

const {
  module: { chooseCheckInTarget },
} = await runnerImport("./src/lib/check-in-rules.ts", { configFile: false });

const day = "2026-12-20";

function challenge(id, overrides = {}) {
  return {
    id,
    name: id,
    startDate: "2026-12-20",
    durationDays: 10,
    attachmentRequired: false,
    ...overrides,
  };
}

function membership(id, checkedIn = false, overrides = {}) {
  return { challenge: challenge(id, overrides), checkedIn };
}

await test("no joined Challenges asks for no Check-in", () => {
  assert.deepEqual(chooseCheckInTarget([], day), { kind: "none" });
});

await test("one active Challenge selects itself or reports it is done", () => {
  const walking = membership("walking");
  assert.deepEqual(chooseCheckInTarget([walking], day), {
    kind: "auto",
    challenge: walking.challenge,
  });
  assert.deepEqual(chooseCheckInTarget([{ ...walking, checkedIn: true }], day), {
    kind: "all_done",
    challenges: [walking.challenge],
  });
});

await test("upcoming and ended Challenges give specific results", () => {
  const upcoming = membership("upcoming", false, { startDate: "2026-12-22" });
  assert.deepEqual(chooseCheckInTarget([upcoming], day), {
    kind: "not_started",
    challenges: [upcoming.challenge],
  });

  const ended = membership("ended", false, { startDate: "2026-12-01", durationDays: 10 });
  assert.deepEqual(chooseCheckInTarget([ended], day), {
    kind: "ended",
    challenges: [ended.challenge],
  });
});

await test("several active Challenges show the picker even with one due", () => {
  const walking = membership("walking", true);
  const reading = membership("reading");
  assert.deepEqual(chooseCheckInTarget([walking, reading], day), {
    kind: "choose",
    challenges: [reading.challenge],
  });
});

await test("several active Challenges report all done when none are due", () => {
  const walking = membership("walking", true);
  const reading = membership("reading", true);
  assert.deepEqual(chooseCheckInTarget([walking, reading], day), {
    kind: "all_done",
    challenges: [walking.challenge, reading.challenge],
  });
});

await test("an active Challenge hides unrelated upcoming and ended ones", () => {
  const upcoming = membership("upcoming", false, { startDate: "2026-12-22" });
  const ended = membership("ended", false, { startDate: "2026-12-01", durationDays: 10 });
  const walking = membership("walking");
  assert.deepEqual(chooseCheckInTarget([upcoming, ended, walking], day), {
    kind: "auto",
    challenge: walking.challenge,
  });
});

await test("upcoming Challenges take precedence over ended ones when none are active", () => {
  const upcoming = membership("upcoming", false, { startDate: "2026-12-22" });
  const ended = membership("ended", false, { startDate: "2026-12-01", durationDays: 10 });
  assert.deepEqual(chooseCheckInTarget([ended, upcoming], day), {
    kind: "not_started",
    challenges: [upcoming.challenge],
  });
});

await test("the Challenge day decides the state", () => {
  const walking = membership("walking");
  assert.equal(chooseCheckInTarget([walking], "2026-12-19").kind, "not_started");
  assert.equal(chooseCheckInTarget([walking], "2026-12-20").kind, "auto");
  assert.equal(chooseCheckInTarget([walking], "2026-12-29").kind, "auto");
  assert.equal(chooseCheckInTarget([walking], "2026-12-30").kind, "ended");
});
