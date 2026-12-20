import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { runnerImport } from "vite";
import { formatChallengeDay, getCurrentChallengeDate } from "../src/lib/challenge-format.ts";
import { beginLink, claimLink, confirmLink, disconnectLink } from "../src/messaging/links.ts";

const {
  module: { handleTelegramWebhook },
} = await runnerImport("./src/messaging/telegram.server.ts", { configFile: false });
const {
  module: { recordCheckIn },
} = await runnerImport("./src/lib/check-in.server.ts", { configFile: false });

const endpoint = "https://spite.example/api/telegram";
const secret = crypto.randomUUID();
const webhookSecret = crypto.randomUUID();
const alexId = 4294967297;
const samId = 4294967298;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

const day = () => getCurrentChallengeDate(new Date());

function shiftDate(date, days) {
  const shifted = new Date(`${date}T00:00:00.000Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

let updateId = 0;

function baseMessage(options = {}) {
  const {
    userId = alexId,
    chatId = userId,
    chatType = "private",
    date = Math.floor(Date.now() / 1000),
    messageId = 1,
    isBot = false,
    username = "alexruns",
    editDate,
  } = options;
  const message = {
    message_id: messageId,
    date,
    chat: { type: chatType, id: chatId },
    from: { id: userId, is_bot: isBot, username },
  };
  if (editDate) message.edit_date = editDate;
  return message;
}

function textUpdate(text, options = {}) {
  return { update_id: ++updateId, message: { ...baseMessage(options), text } };
}

function photoUpdate(options = {}) {
  const {
    fileId = "photo-1",
    fileUniqueId = `${fileId}-unique`,
    caption,
    sizes,
    mediaGroupId,
    ...rest
  } = options;
  const message = {
    ...baseMessage(rest),
    photo: sizes ?? [
      { file_id: fileId, file_unique_id: fileUniqueId, file_size: 100, width: 1000, height: 1000 },
    ],
  };
  if (caption !== undefined) message.caption = caption;
  if (mediaGroupId) message.media_group_id = mediaGroupId;
  return { update_id: ++updateId, message };
}

function documentUpdate(document, options = {}) {
  const { caption, mediaGroupId, ...rest } = options;
  const message = { ...baseMessage(rest), document };
  if (caption !== undefined) message.caption = caption;
  if (mediaGroupId) message.media_group_id = mediaGroupId;
  return { update_id: ++updateId, message };
}

function callbackUpdate(data, options = {}) {
  const {
    id = crypto.randomUUID(),
    userId = alexId,
    chatId = userId,
    chatType = "private",
    messageId = 500,
    isBot = false,
    username = "alexruns",
  } = options;
  return {
    update_id: ++updateId,
    callback_query: {
      id,
      from: { id: userId, is_bot: isBot, username },
      ...(data === undefined ? {} : { data }),
      message: { message_id: messageId, chat: { type: chatType, id: chatId } },
    },
  };
}

// Use the real migrations and the Drizzle D1 methods the check-in core calls.
function database(t) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  t.after(() => sqlite.close());
  for (const file of globSync("drizzle/*/migration.sql").sort()) {
    sqlite.exec(readFileSync(file, "utf8"));
  }
  for (const userId of ["alex", "sam"]) {
    sqlite
      .prepare("INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,1,1)")
      .run(userId, userId, `${userId}@example.test`);
  }
  return {
    sqlite,
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      const rawStmt = sqlite.prepare(sql);
      rawStmt.setReturnArrays(true);
      return {
        bind(...args) {
          return {
            first: async () => stmt.get(...args) ?? null,
            all: async () => ({ results: stmt.all(...args) }),
            raw: async () => rawStmt.all(...args),
            run() {
              const results = stmt.all(...args);
              return { results, meta: sqlite.prepare("SELECT changes() AS changes").get() };
            },
          };
        },
      };
    },
    batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((stmt) => stmt.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function attachments() {
  const objects = new Map();
  const state = { failPut: false, puts: 0, deletes: 0 };
  return {
    objects,
    state,
    async put(key, bytes, options) {
      state.puts++;
      if (state.failPut) throw new Error("R2 unavailable");
      objects.set(key, { bytes, options });
    },
    async delete(key) {
      state.deletes++;
      objects.delete(key);
    },
  };
}

function telegram(t) {
  const calls = [];
  const messages = [];
  const callbacks = [];
  const edits = [];
  const markupEdits = [];
  const files = new Map();
  const downloads = [];
  const failures = new Map();
  let nextMessageId = 500;

  const api = {
    calls,
    messages,
    callbacks,
    edits,
    markupEdits,
    files,
    downloads,
    fail(method, status) {
      const queue = failures.get(method) ?? [];
      queue.push(status);
      failures.set(method, queue);
    },
    addFile(fileId, bytes, { filePath, fileSize, downloadBytes } = {}) {
      const path = filePath ?? `photos/${files.size + 1}.bin`;
      files.set(fileId, {
        file_path: path,
        file_size: fileSize ?? bytes.length,
        bytes,
        downloadBytes,
      });
      return path;
    },
  };

  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    const href = String(url);
    const fileMatch = href.match(/^https:\/\/api\.telegram\.org\/file\/bot[^/]+\/(.+)$/);
    if (fileMatch) {
      const path = fileMatch[1];
      downloads.push(path);
      const queued = failures.get("download");
      if (queued?.length) return new Response(null, { status: queued.shift() });
      const file = [...files.values()].find((item) => item.file_path === path);
      if (!file) return new Response(null, { status: 404 });
      return new Response(file.downloadBytes ?? file.bytes);
    }

    const method = new URL(href).pathname.split("/").at(-1);
    const data = options.body ? JSON.parse(options.body) : {};
    calls.push({ method, data });
    const queued = failures.get(method);
    if (queued?.length) {
      const status = queued.shift();
      return Response.json({ ok: false, error_code: status }, { status });
    }

    switch (method) {
      case "sendMessage":
        messages.push(data);
        return Response.json({ ok: true, result: { message_id: ++nextMessageId } });
      case "sendRichMessage":
        messages.push(data);
        return Response.json({ ok: true, result: { message_id: ++nextMessageId } });
      case "answerCallbackQuery":
        callbacks.push(data);
        return Response.json({ ok: true, result: true });
      case "editMessageText":
        edits.push(data);
        return Response.json({ ok: true, result: true });
      case "editMessageReplyMarkup":
        markupEdits.push(data);
        return Response.json({ ok: true, result: true });
      case "getFile": {
        const file = files.get(data.file_id);
        if (!file) return Response.json({ ok: false }, { status: 400 });
        return Response.json({
          ok: true,
          result: { file_path: file.file_path, file_size: file.file_size },
        });
      }
      default:
        throw new Error(`Unexpected Telegram method: ${method}`);
    }
  });
  return api;
}

function setup(t) {
  const db = database(t);
  const bucket = attachments();
  const api = telegram(t);
  const env = {
    DB: db,
    ATTACHMENTS: bucket,
    BETTER_AUTH_URL: "https://spite.example",
    TELEGRAM_BOT_USERNAME: "SpiteClubTestBot",
    TELEGRAM_BOT_TOKEN: "test-token",
    TELEGRAM_WEBHOOK_SECRET: webhookSecret,
    MESSAGING_LINK_SECRET: secret,
  };
  const send = (update) =>
    handleTelegramWebhook(
      new Request(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": webhookSecret,
        },
        body: JSON.stringify(update),
      }),
      env,
    );
  return { db, bucket, api, env, send };
}

async function link(db, { userId = "alex", externalUserId = String(alexId) } = {}) {
  const request = await beginLink(db, { provider: "telegram", userId });
  const code = await claimLink(
    db,
    secret,
    { provider: "telegram", externalUserId, displayName: "@alexruns" },
    request.token,
  );
  const result = await confirmLink(db, secret, { provider: "telegram", userId }, request.id, code);
  assert.equal(result.status, "linked");
  return result.link;
}

function addChallenge(
  db,
  {
    id = crypto.randomUUID(),
    name = "Walking",
    startDate = day(),
    durationDays = 10,
    attachmentRequired = false,
  } = {},
) {
  db.sqlite
    .prepare(
      `INSERT INTO challenge (id,name,description,start_date,duration_days,frequency,
        attachment_required,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id,
      name,
      null,
      startDate,
      durationDays,
      "daily",
      attachmentRequired ? 1 : 0,
      "alex",
      Date.now(),
      Date.now(),
    );
  return id;
}

let joinedAt = Date.now();

function join(db, challengeId, userId = "alex") {
  const id = crypto.randomUUID();
  db.sqlite
    .prepare("INSERT INTO participant (id,challenge_id,user_id,joined_at) VALUES (?,?,?,?)")
    .run(id, challengeId, userId, ++joinedAt);
  return id;
}

function addCheckInRow(db, participantId, options = {}) {
  db.sqlite
    .prepare(
      `INSERT INTO check_in (id,participant_id,note,attachment_key,challenge_date,created_at)
      VALUES (?,?,?,?,?,?)`,
    )
    .run(
      crypto.randomUUID(),
      participantId,
      options.note ?? null,
      options.attachmentKey ?? null,
      options.challengeDate ?? day(),
      Date.now(),
    );
}

function checkInCount(db) {
  return db.sqlite.prepare("SELECT count(*) AS count FROM check_in").get().count;
}

function interactionCount(db) {
  return db.sqlite.prepare("SELECT count(*) AS count FROM messaging_interaction").get().count;
}

await test("ignores groups, bot senders, edited messages, and unknown updates", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db);
  join(db, challengeId, "alex");

  const statuses = await Promise.all([
    send(textUpdate("/checkin", { chatType: "group" })),
    send(textUpdate("/checkin", { isBot: true })),
    send(textUpdate("/checkin", { editDate: Math.floor(Date.now() / 1000) })),
    send({ update_id: 999, edited_message: { message_id: 1 } }),
  ]);
  assert.ok(statuses.every((response) => response.status === 204));
  assert.equal(api.calls.length, 0);
  assert.equal(interactionCount(db), 0);
});

await test("rejects an album with one reply and no Check-in", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Walking" });
  join(db, challengeId, "alex");

  const first = photoUpdate({ fileId: "album-photo", mediaGroupId: "album-1" });
  const second = photoUpdate({ fileId: "album-photo", mediaGroupId: "album-1" });
  assert.equal((await send(first)).status, 204);
  assert.equal((await send(second)).status, 204);

  assert.equal(api.messages.length, 1);
  assert.equal(api.messages[0].text, "Send one photo at a time.");
  assert.equal(api.downloads.length, 0);
  assert.equal(checkInCount(db), 0);
});

await test("Challenge commands explain linking, empty lists, upcoming Challenges, and ended Challenges", async (t) => {
  const { db, api, send } = setup(t);

  async function expectBoth(pattern) {
    for (const command of ["/checkin", "/leaderboard"]) {
      assert.equal((await send(textUpdate(command))).status, 204);
      assert.match(api.messages.at(-1).text, pattern);
      assert.equal(interactionCount(db), 0);
    }
  }

  await expectBoth(/Connect Telegram first/);
  await link(db);
  await expectBoth(/You have not joined any Challenges.*https:\/\/spite\.example\/challenges/);

  const upcoming = addChallenge(db, { name: "Yoga", startDate: shiftDate(day(), 2) });
  join(db, upcoming, "alex");
  await expectBoth(/Yoga starts on/);

  db.sqlite.prepare("DELETE FROM challenge WHERE id = ?").run(upcoming);
  const ended = addChallenge(db, {
    name: "Run",
    startDate: shiftDate(day(), -20),
    durationDays: 5,
  });
  join(db, ended, "alex");
  await expectBoth(/Run ended on/);
  assert.equal(checkInCount(db), 0);
});

await test("/checkin with one optional Challenge offers skip and saves without a photo", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Reading", attachmentRequired: false });
  join(db, challengeId, "alex");

  await send(textUpdate("/checkin"));
  const prompt = api.messages.at(-1);
  assert.equal(prompt.text, "Reading: send a photo, or tap Check in without a photo.");
  const skip = prompt.reply_markup.inline_keyboard[0][0];
  assert.equal(skip.text, "Check in without a photo");
  assert.match(skip.callback_data, /^skip:/);
  const interactionId = skip.callback_data.slice("skip:".length);

  const row = db.sqlite
    .prepare("SELECT * FROM messaging_interaction WHERE id = ?")
    .get(interactionId);
  assert.equal(row.state, "awaiting_photo_or_skip");
  assert.equal(row.challenge_id, challengeId);
  assert.equal(checkInCount(db), 0);

  await send(textUpdate("/checkin"));
  assert.equal(api.messages.at(-1).text, "Finish your Check-in or send /cancel.");

  assert.equal((await send(callbackUpdate(skip.callback_data))).status, 204);
  assert.equal(checkInCount(db), 1);
  const checkIn = db.sqlite.prepare("SELECT * FROM check_in").get();
  assert.equal(checkIn.attachment_key, null);
  assert.equal(checkIn.note, null);
  assert.equal(checkIn.challenge_date, day());
  assert.equal(interactionCount(db), 0);
  const edit = api.edits.at(-1);
  const markdown = edit.rich_message.markdown;
  assert.match(markdown, /Checked in for Reading/);
  assert.match(markdown, new RegExp(formatChallengeDay(day())));
  assert.match(markdown, /\| Rank \| Participant \| Check-ins \|/);
  assert.match(markdown, /\| 1 \| alex \| 1 \|/);
  assert.match(markdown, /\[View Challenge\]\(https:\/\/spite\.example\/challenges\//);
  assert.deepEqual(edit.reply_markup.inline_keyboard, []);
  assert.ok(api.callbacks.at(-1).callback_query_id);
});

await test("Check-in success renders the Challenge leaderboard as a Markdown table", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  await link(db, { userId: "sam", externalUserId: String(samId) });
  const challengeId = addChallenge(db, {
    name: "Walking",
    startDate: shiftDate(day(), -2),
    durationDays: 30,
  });
  join(db, challengeId, "alex");
  const samParticipant = join(db, challengeId, "sam");
  addCheckInRow(db, samParticipant, { challengeDate: shiftDate(day(), -1) });
  addCheckInRow(db, samParticipant, { challengeDate: shiftDate(day(), -2) });

  await send(textUpdate("/checkin"));
  const skip = api.messages.at(-1).reply_markup.inline_keyboard[0][0];
  await send(callbackUpdate(skip.callback_data));

  const markdown = api.edits.at(-1).rich_message.markdown;
  assert.ok(
    markdown.startsWith(`Checked in for Walking · ${formatChallengeDay(day())} (IST).\n\n`),
  );
  assert.match(
    markdown,
    /\| Rank \| Participant \| Check-ins \|\n\| ---: \| :--- \| ---: \|\n\| 1 \| sam \| 2 \|\n\| 2 \| alex \| 1 \|/,
  );
  assert.match(
    markdown,
    new RegExp(
      `\\n\\n\\[View Challenge\\]\\(https://spite\\.example/challenges/${challengeId}\\)$`,
    ),
  );

  await send(textUpdate("/leaderboard@SpiteClubTestBot"));
  assert.equal(
    api.messages.at(-1).rich_message.markdown,
    markdown.replace(/^Checked in for Walking .+/, "Leaderboard for Walking · Day 3 of 30"),
  );
  assert.equal(checkInCount(db), 3);
  assert.equal(interactionCount(db), 0);
});

await test("/leaderboard shows all active joined Challenges and edits the picker with current scores", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  join(db, addChallenge(db, { name: "Reading" }));
  join(db, addChallenge(db, { name: "Yoga", startDate: shiftDate(day(), 2) }));
  join(db, addChallenge(db, { name: "Run", startDate: shiftDate(day(), -20) }));
  join(db, addChallenge(db, { name: "Swimming" }), "sam");
  const walking = addChallenge(db, {
    name: "Walking",
    attachmentRequired: true,
    startDate: shiftDate(day(), -9),
    durationDays: 10,
  });
  addCheckInRow(db, join(db, walking));
  const sam = join(db, walking, "sam");

  await send(textUpdate("/leaderboard"));
  const picker = api.messages.at(-1);
  assert.equal(picker.text, "Which Challenge leaderboard do you want to view?");
  const rows = picker.reply_markup.inline_keyboard;
  assert.deepEqual(
    rows.map(([button]) => button.text),
    ["Reading", "Walking", "Cancel"],
  );
  const pick = rows[1][0].callback_data;
  addCheckInRow(db, sam);
  assert.equal((await send(callbackUpdate(pick, { messageId: 501 }))).status, 204);
  const edit = api.edits.at(-1);
  assert.equal(edit.message_id, 501);
  assert.deepEqual(edit.reply_markup.inline_keyboard, []);
  assert.equal(
    edit.rich_message.markdown,
    [
      "Leaderboard for Walking · Day 10 of 10",
      "",
      "| Rank | Participant | Check-ins |",
      "| ---: | :--- | ---: |",
      "| 1 | alex | 1 |",
      "| 1 | sam | 1 |",
      "",
      `[View Challenge](https://spite.example/challenges/${walking})`,
    ].join("\n"),
  );
  assert.equal(interactionCount(db), 0);
  await send(callbackUpdate(pick));
  assert.equal(api.callbacks.at(-1).text, "That selection was already used.");
  assert.equal(api.edits.length, 1);
  assert.equal(checkInCount(db), 2);
});

await test("/leaderboard shows zero scores and never starts a Check-in", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  join(db, addChallenge(db, { name: "Walk | Run", attachmentRequired: true }));
  await send(textUpdate("/leaderboard"));
  const markdown = api.messages.at(-1).rich_message.markdown;
  assert.ok(markdown.startsWith("Leaderboard for Walk \\| Run · Day 1 of 10\n\n"));
  assert.ok(markdown.includes("| 1 | alex | 0 |"));
  assert.equal(interactionCount(db), 0);
  assert.equal(checkInCount(db), 0);
});

await test("/leaderboard advances the Challenge day at IST midnight", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-20T18:29:59Z") });
  const { db, api, send } = setup(t);
  await link(db);
  join(db, addChallenge(db, { startDate: "2026-12-20", durationDays: 30 }));
  await send(textUpdate("/leaderboard"));
  assert.match(
    api.messages.at(-1).rich_message.markdown,
    /^Leaderboard for Walking · Day 1 of 30\n/,
  );
  t.mock.timers.tick(1000);
  await send(textUpdate("/leaderboard"));
  assert.match(
    api.messages.at(-1).rich_message.markdown,
    /^Leaderboard for Walking · Day 2 of 30\n/,
  );
});

await test("a leaderboard pick for a due Challenge uses the shared picker without starting a Check-in", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  join(db, addChallenge(db));
  join(db, addChallenge(db, { name: "Reading" }));

  await send(textUpdate("/leaderboard"));
  const picker = db.sqlite.prepare("SELECT id, state FROM messaging_interaction").get();
  assert.equal(picker.state, "awaiting_challenge");
  assert.match(picker.id, /^lb-/);
  const pick = api.messages.at(-1).reply_markup.inline_keyboard[0][0].callback_data;
  assert.equal((await send(callbackUpdate(pick))).status, 204);
  assert.match(api.edits.at(-1).rich_message.markdown, /^Leaderboard for Walking/);
  assert.equal(interactionCount(db), 0);
  assert.equal(checkInCount(db), 0);
});

await test("leaderboard and Check-in pickers protect pending requests and support cancellation", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  join(db, addChallenge(db));
  join(db, addChallenge(db, { name: "Reading" }));
  await send(textUpdate("/leaderboard"));
  const rows = api.messages.at(-1).reply_markup.inline_keyboard;
  const id = rows[0][0].callback_data.split(":")[1];
  await send(callbackUpdate(`skip:${id}`));
  assert.equal(api.callbacks.at(-1).text, "That selection is not valid.");
  await send(photoUpdate());
  assert.equal(api.messages.at(-1).text, "Finish choosing a Challenge or send /cancel.");
  assert.equal(api.downloads.length, 0);
  await send(textUpdate("/checkin"));
  assert.equal(api.messages.at(-1).text, "Finish choosing a Challenge or send /cancel.");
  await send(callbackUpdate(rows.at(-1)[0].callback_data));
  assert.equal(api.edits.at(-1).text, "Cancelled.");
  assert.equal(interactionCount(db), 0);

  await send(textUpdate("/leaderboard"));
  await send(textUpdate("/cancel"));
  assert.equal(api.messages.at(-1).text, "Cancelled.");
  assert.equal(interactionCount(db), 0);
  await send(textUpdate("/checkin"));
  const pick = api.messages.at(-1).reply_markup.inline_keyboard[0][0].callback_data;
  await send(textUpdate("/leaderboard"));
  assert.equal(api.messages.at(-1).text, "Finish choosing a Challenge or send /cancel.");
  await send(callbackUpdate(pick));
  assert.match(api.edits.at(-1).text, /Walking: send a photo/);
  assert.equal(checkInCount(db), 0);
});

await test("leaderboard taps recheck membership and direct expired selections to /leaderboard", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const participant = join(db, addChallenge(db));
  join(db, addChallenge(db, { name: "Reading" }));
  api.fail("sendMessage", 429);
  const update = textUpdate("/leaderboard");
  assert.equal((await send(update)).status, 503);
  assert.equal(interactionCount(db), 0);
  assert.equal((await send(update)).status, 204);
  const expired = api.messages.at(-1).reply_markup.inline_keyboard[0][0].callback_data;
  db.sqlite.exec("UPDATE messaging_interaction SET created_at = 1, expires_at = 2");
  await send(callbackUpdate(expired));
  assert.equal(api.edits.at(-1).text, "That request expired. Send /leaderboard to start again.");

  await send(textUpdate("/leaderboard"));
  const pick = api.messages.at(-1).reply_markup.inline_keyboard[0][0].callback_data;
  db.sqlite.prepare("DELETE FROM participant WHERE id = ?").run(participant);
  await send(callbackUpdate(pick));
  assert.equal(api.edits.at(-1).text, "That Challenge is no longer available.");
  assert.equal(interactionCount(db), 0);
  assert.equal(checkInCount(db), 0);
});

await test("/checkin with a required Challenge waits for a photo and recovers from R2 failures", async (t) => {
  const { db, bucket, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Walking", attachmentRequired: true });
  join(db, challengeId, "alex");

  await send(textUpdate("/checkin"));
  const prompt = api.messages.at(-1);
  assert.equal(prompt.text, "Walking requires a photo. Send one here to check in.");
  assert.equal("reply_markup" in prompt, false);
  const interactionId = db.sqlite.prepare("SELECT id FROM messaging_interaction").get().id;

  await send(callbackUpdate(`skip:${String(interactionId)}`));
  assert.equal(checkInCount(db), 0);
  assert.equal(interactionCount(db), 1);
  assert.equal(api.edits.at(-1).text, "Walking requires a photo. Send one here to check in.");

  api.addFile("walk-photo", JPEG);
  bucket.state.failPut = true;
  assert.equal(
    (await send(photoUpdate({ fileId: "walk-photo", caption: "  Morning walk  " }))).status,
    503,
  );
  assert.equal(checkInCount(db), 0);
  assert.equal(interactionCount(db), 1);
  assert.equal(bucket.objects.size, 0);
  assert.match(api.messages.at(-1).text, /We could not save your photo/);

  bucket.state.failPut = false;
  assert.equal(
    (await send(photoUpdate({ fileId: "walk-photo", caption: "  Morning walk  " }))).status,
    204,
  );
  assert.equal(checkInCount(db), 1);
  const checkIn = db.sqlite.prepare("SELECT * FROM check_in").get();
  assert.equal(checkIn.note, "Morning walk");
  assert.ok(checkIn.attachment_key);
  assert.equal(checkIn.challenge_date, day());
  assert.equal(bucket.objects.size, 1);
  assert.equal(interactionCount(db), 0);
  assert.match(api.messages.at(-1).rich_message.markdown, /Checked in for Walking/);
});

await test("failed photo download keeps a pending Challenge prompt", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Walking", attachmentRequired: true });
  join(db, challengeId, "alex");

  await send(textUpdate("/checkin"));
  assert.equal(interactionCount(db), 1);
  await send(photoUpdate({ fileId: "missing-photo" }));
  assert.equal(api.messages.at(-1).text, "We could not download that photo. Send it again.");
  assert.equal(interactionCount(db), 1);
  assert.equal(checkInCount(db), 0);
});

await test("several active Challenges show a picker, then pick, skip, and /cancel work", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const walking = addChallenge(db, { name: "Walking" });
  join(db, walking, "alex");
  const reading = addChallenge(db, { name: "Reading" });
  join(db, reading, "alex");

  await send(textUpdate("/checkin"));
  const picker = api.messages.at(-1);
  assert.equal(picker.text, "Which Challenge do you want to check in to?");
  const rows = picker.reply_markup.inline_keyboard;
  assert.deepEqual(
    rows.map((row) => row[0].text),
    ["Walking", "Reading", "Cancel"],
  );
  const interactionId = rows[0][0].callback_data.split(":")[1];

  await send(callbackUpdate(rows[0][0].callback_data, { messageId: 501 }));
  assert.equal(checkInCount(db), 0);
  const row = db.sqlite
    .prepare("SELECT * FROM messaging_interaction WHERE id = ?")
    .get(interactionId);
  assert.equal(row.state, "awaiting_photo_or_skip");
  assert.equal(row.challenge_id, walking);
  assert.equal(row.choices, null);
  assert.equal(api.edits.at(-1).text, "Walking: send a photo, or tap Check in without a photo.");

  await send(textUpdate("/cancel"));
  assert.equal(api.messages.at(-1).text, "Cancelled.");
  assert.equal(interactionCount(db), 0);
  assert.equal(checkInCount(db), 0);

  await send(textUpdate("/checkin"));
  const secondPicker = api.messages.at(-1);
  const secondRows = secondPicker.reply_markup.inline_keyboard;
  await send(callbackUpdate(secondRows[1][0].callback_data, { messageId: 502 }));
  const prompt = api.edits.at(-1);
  assert.equal(prompt.text, "Reading: send a photo, or tap Check in without a photo.");
  const skip = prompt.reply_markup.inline_keyboard[0][0];
  await send(callbackUpdate(skip.callback_data, { messageId: 502 }));
  assert.equal(checkInCount(db), 1);
  const checkIn = db.sqlite.prepare("SELECT * FROM check_in").get();
  assert.equal(checkIn.attachment_key, null);
  assert.equal(checkIn.challenge_date, day());
  const saved = db.sqlite
    .prepare("SELECT challenge_id FROM participant WHERE id = ?")
    .get(checkIn.participant_id);
  assert.equal(saved.challenge_id, reading);
  assert.equal(interactionCount(db), 0);
});

await test("Cancel button and callback validation reject stale, other-user, and wrong-chat taps", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  await link(db, { userId: "sam", externalUserId: String(samId) });
  const first = addChallenge(db, { name: "Walking" });
  join(db, first, "alex");
  const second = addChallenge(db, { name: "Reading" });
  join(db, second, "alex");

  await send(textUpdate("/checkin"));
  const rows = api.messages.at(-1).reply_markup.inline_keyboard;
  const pick = rows[0][0];
  assert.equal((await send(callbackUpdate(pick.callback_data, { userId: samId }))).status, 204);
  assert.equal(api.callbacks.at(-1).text, "That selection is not valid.");
  assert.equal(interactionCount(db), 1);

  const chatMismatch = await send(callbackUpdate(pick.callback_data, { chatId: 777777 }));
  assert.equal(chatMismatch.status, 204);
  assert.equal(api.callbacks.at(-1).text, "That selection is not valid.");
  assert.equal(interactionCount(db), 1);

  const cancel = rows.at(-1)[0];
  assert.equal(cancel.text, "Cancel");
  const editsBefore = api.edits.length;
  await send(callbackUpdate(cancel.callback_data, { id: "cancel-1" }));
  assert.equal(interactionCount(db), 0);
  assert.equal(api.edits.at(-1).text, "Cancelled.");
  assert.equal(api.edits.length, editsBefore + 1);

  await send(callbackUpdate(cancel.callback_data, { id: "cancel-2" }));
  assert.equal(api.callbacks.at(-1).text, "That selection was already used.");
  assert.equal(api.edits.length, editsBefore + 1);
  assert.equal(checkInCount(db), 0);
});

await test("photo-first with several Challenges saves after one pick and keeps the Note", async (t) => {
  const { db, bucket, api, send } = setup(t);
  await link(db);
  const walking = addChallenge(db, { name: "Walking" });
  join(db, walking, "alex");
  const reading = addChallenge(db, { name: "Reading" });
  join(db, reading, "alex");
  api.addFile("photo-first", JPEG);

  assert.equal(
    (await send(photoUpdate({ fileId: "photo-first", caption: "  Evening  " }))).status,
    204,
  );
  assert.equal(checkInCount(db), 0);
  const prompt = api.messages.at(-1);
  assert.equal(prompt.text, "Which Challenge is this for?");
  const rows = prompt.reply_markup.inline_keyboard;
  assert.deepEqual(
    rows.map((row) => row[0].text),
    ["Walking", "Reading", "Cancel"],
  );
  const pick = rows[1][0];
  const interactionId = pick.callback_data.split(":")[1];
  const row = db.sqlite
    .prepare("SELECT * FROM messaging_interaction WHERE id = ?")
    .get(interactionId);
  assert.equal(row.state, "awaiting_choice");
  assert.equal(row.media_file_id, "photo-first");
  assert.equal(row.media_file_unique_id, "photo-first-unique");
  assert.equal(row.note, "Evening");
  assert.equal(row.challenge_date, day());
  assert.equal(row.choices, JSON.stringify([walking, reading]));

  const editsBefore = api.edits.length;
  assert.equal(
    (await send(callbackUpdate(pick.callback_data, { id: "pick-1", messageId: 500 }))).status,
    204,
  );
  assert.equal(checkInCount(db), 1);
  const checkIn = db.sqlite.prepare("SELECT * FROM check_in").get();
  assert.equal(checkIn.note, "Evening");
  assert.ok(checkIn.attachment_key);
  assert.equal(checkIn.challenge_date, day());
  assert.equal(bucket.objects.size, 1);
  assert.equal(interactionCount(db), 0);
  assert.equal(api.edits.length, editsBefore + 1);
  assert.match(api.edits.at(-1).rich_message.markdown, /Checked in for Reading/);
  assert.deepEqual(api.edits.at(-1).reply_markup.inline_keyboard, []);

  assert.equal(
    (await send(callbackUpdate(pick.callback_data, { id: "pick-2", messageId: 500 }))).status,
    204,
  );
  assert.equal(api.callbacks.at(-1).text, "That selection was already used.");
  assert.equal(api.edits.length, editsBefore + 1);
  assert.equal(checkInCount(db), 1);
  assert.equal(bucket.objects.size, 1);
});

await test("photo-first with one Challenge saves once and rejects duplicates and earlier days", async (t) => {
  const { db, bucket, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Walking" });
  join(db, challengeId, "alex");
  api.addFile("walk-1", JPEG);
  const date = Math.floor(Date.now() / 1000);

  assert.equal(
    (await send(photoUpdate({ fileId: "walk-1", caption: " Walk ", date }))).status,
    204,
  );
  assert.equal(checkInCount(db), 1);
  const checkIn = db.sqlite.prepare("SELECT * FROM check_in").get();
  assert.equal(checkIn.note, "Walk");
  assert.equal(checkIn.challenge_date, day());
  assert.equal(bucket.objects.size, 1);
  assert.match(api.messages.at(-1).rich_message.markdown, /Checked in for Walking/);
  const downloadsAfterSave = api.downloads.length;

  await send(photoUpdate({ fileId: "walk-1", date }));
  assert.equal(checkInCount(db), 1);
  assert.equal(api.messages.at(-1).text, "You already checked in for Walking today.");
  assert.equal(api.downloads.length, downloadsAfterSave);

  await send(photoUpdate({ fileId: "walk-1", date: date - 2 * 24 * 60 * 60 }));
  assert.equal(checkInCount(db), 1);
  assert.equal(api.messages.at(-1).text, "That photo is from an earlier day. Send a new one.");
  assert.equal(api.downloads.length, downloadsAfterSave);
});

await test("photo-first shows only due Challenges and reports when all active ones are done", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const walking = addChallenge(db, { name: "Walking" });
  const walkingParticipant = join(db, walking, "alex");
  const reading = addChallenge(db, { name: "Reading" });
  join(db, reading, "alex");
  addCheckInRow(db, walkingParticipant);
  api.addFile("multi-photo", JPEG);

  await send(photoUpdate({ fileId: "multi-photo" }));
  const prompt = api.messages.at(-1);
  assert.equal(prompt.text, "Which Challenge is this for?");
  const rows = prompt.reply_markup.inline_keyboard;
  assert.deepEqual(
    rows.map((row) => row[0].text),
    ["Reading", "Cancel"],
  );
  assert.equal(checkInCount(db), 1);
  assert.equal(api.downloads.length, 0);
  const cancel = rows.at(-1)[0];
  await send(callbackUpdate(cancel.callback_data));
  assert.equal(interactionCount(db), 0);
  assert.equal(api.edits.at(-1).text, "Cancelled.");

  const readingParticipant = db.sqlite
    .prepare("SELECT id FROM participant WHERE challenge_id = ?")
    .get(reading).id;
  addCheckInRow(db, readingParticipant);
  await send(photoUpdate({ fileId: "multi-photo" }));
  assert.equal(
    api.messages.at(-1).text,
    "You already checked in for all your active Challenges today.",
  );
  assert.equal(api.downloads.length, 0);
  assert.equal(checkInCount(db), 2);
  assert.equal(interactionCount(db), 0);
});

await test("media validation rejects bad types, long Notes, bad bytes, oversize downloads, and accepts WebP documents", async (t) => {
  const { db, bucket, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Walking" });
  join(db, challengeId, "alex");

  await send(
    documentUpdate({
      file_id: "pdf",
      file_unique_id: "pdf-unique",
      mime_type: "application/pdf",
      file_size: 100,
    }),
  );
  assert.equal(api.messages.at(-1).text, "Send a JPEG, PNG, or WebP image.");

  await send(
    documentUpdate({
      file_id: "big-doc",
      file_unique_id: "big-doc-unique",
      mime_type: "image/png",
      file_size: 5 * 1024 * 1024 + 1,
    }),
  );
  assert.equal(api.messages.at(-1).text, "Send an image 5 MB or smaller.");

  api.addFile("walk-valid", JPEG);
  await send(photoUpdate({ fileId: "walk-valid", caption: "x".repeat(1001) }));
  assert.equal(
    api.messages.at(-1).text,
    "Note must be 1,000 characters or fewer. Send the photo again with a shorter note.",
  );
  assert.equal(api.downloads.length, 0);
  assert.equal(checkInCount(db), 0);

  api.addFile("bad-image", new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
  await send(
    documentUpdate({
      file_id: "bad-image",
      file_unique_id: "bad-image-unique",
      mime_type: "image/png",
      file_size: 12,
    }),
  );
  assert.equal(api.messages.at(-1).text, "Send a JPEG, PNG, or WebP image.");
  assert.equal(checkInCount(db), 0);
  assert.equal(bucket.objects.size, 0);

  api.addFile("stream-big", PNG, {
    fileSize: 100,
    downloadBytes: new Uint8Array(5 * 1024 * 1024 + 1),
  });
  await send(photoUpdate({ fileId: "stream-big" }));
  assert.equal(api.messages.at(-1).text, "Send an image 5 MB or smaller.");
  assert.equal(checkInCount(db), 0);

  api.addFile("doc-webp", WEBP);
  await send(
    documentUpdate({
      file_id: "doc-webp",
      file_unique_id: "doc-webp-unique",
      mime_type: "image/webp",
      file_size: WEBP.length,
    }),
  );
  assert.equal(checkInCount(db), 1);
  assert.equal(bucket.objects.size, 1);
  const [stored] = [...bucket.objects.values()];
  assert.equal(stored.options.httpMetadata.contentType, "image/webp");
  assert.match(api.messages.at(-1).rich_message.markdown, /Checked in for Walking/);
});

await test("photo selection picks the largest fitting size and clamps future timestamps", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, {
    name: "Today",
    attachmentRequired: true,
    durationDays: 1,
  });
  join(db, challengeId, "alex");
  api.addFile("photo-medium", JPEG);

  const huge = {
    file_id: "photo-huge",
    file_unique_id: "photo-huge-unique",
    file_size: 5 * 1024 * 1024 + 1,
    width: 4000,
    height: 3000,
  };
  await send(
    photoUpdate({
      sizes: [huge],
    }),
  );
  assert.equal(api.messages.at(-1).text, "Send an image 5 MB or smaller.");
  assert.equal(api.downloads.length, 0);

  const future = Math.floor(Date.now() / 1000) + 2 * 24 * 60 * 60;
  await send(
    photoUpdate({
      date: future,
      messageId: 7,
      sizes: [
        huge,
        {
          file_id: "photo-medium",
          file_unique_id: "photo-medium-unique",
          file_size: JPEG.length,
          width: 1000,
          height: 800,
        },
        {
          file_id: "photo-small",
          file_unique_id: "photo-small-unique",
          file_size: 10,
          width: 100,
          height: 100,
        },
      ],
    }),
  );
  assert.equal(checkInCount(db), 1);
  const checkIn = db.sqlite.prepare("SELECT * FROM check_in").get();
  assert.equal(checkIn.challenge_date, day());
  assert.equal(api.calls.find((call) => call.method === "getFile").data.file_id, "photo-medium");
  assert.match(api.messages.at(-1).rich_message.markdown, /Checked in for Today/);
});

await test("expired interactions reject callbacks and clean up", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Reading" });
  join(db, challengeId, "alex");

  await send(textUpdate("/checkin"));
  const skip = api.messages.at(-1).reply_markup.inline_keyboard[0][0];
  const interactionId = skip.callback_data.split(":")[1];
  db.sqlite
    .prepare("UPDATE messaging_interaction SET created_at = 1, expires_at = 2 WHERE id = ?")
    .run(interactionId);

  assert.equal((await send(callbackUpdate(skip.callback_data, { id: "expired-1" }))).status, 204);
  assert.equal(checkInCount(db), 0);
  assert.equal(interactionCount(db), 0);
  assert.match(api.callbacks.at(-1).text, /expired/);
  assert.equal(api.edits.at(-1).text, "That Check-in expired. Send /checkin to start again.");

  await send(textUpdate("/cancel"));
  assert.equal(api.messages.at(-1).text, "Nothing to cancel.");
});

await test("Telegram 429 returns 503 and a retry does not duplicate the Check-in", async (t) => {
  const { db, bucket, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Walking" });
  join(db, challengeId, "alex");
  api.addFile("walk-retry", JPEG);
  api.fail("sendRichMessage", 429);
  const update = photoUpdate({ fileId: "walk-retry", caption: "Retry" });

  assert.equal((await send(update)).status, 503);
  assert.equal(checkInCount(db), 1);
  assert.equal(bucket.objects.size, 1);

  assert.equal((await send(update)).status, 204);
  assert.equal(checkInCount(db), 1);
  assert.equal(bucket.objects.size, 1);
  assert.equal(api.messages.at(-1).text, "You already checked in for Walking today.");
});

await test("R2 failure leaves no Check-in and D1 failure removes the uploaded object", async (t) => {
  const { db, bucket, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Walking" });
  join(db, challengeId, "alex");
  api.addFile("walk-storage", PNG);

  bucket.state.failPut = true;
  assert.equal((await send(photoUpdate({ fileId: "walk-storage" }))).status, 503);
  assert.equal(checkInCount(db), 0);
  assert.equal(bucket.objects.size, 0);
  assert.match(api.messages.at(-1).text, /We could not save your photo/);

  bucket.state.failPut = false;
  db.sqlite.exec(
    "CREATE TRIGGER fail_check_in BEFORE INSERT ON check_in BEGIN SELECT RAISE(ABORT, 'disk full'); END",
  );
  assert.equal((await send(photoUpdate({ fileId: "walk-storage" }))).status, 503);
  assert.equal(checkInCount(db), 0);
  assert.equal(bucket.objects.size, 0);
  assert.ok(bucket.state.puts >= 2);
  assert.ok(bucket.state.deletes >= 1);
  assert.equal(api.messages.at(-1).text, "We could not save your Check-in. Please try again.");
});

await test("a web and Telegram Check-in race still saves one row", async (t) => {
  const { db, bucket, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Reading", attachmentRequired: false });
  join(db, challengeId, "alex");
  api.addFile("race-photo", JPEG);

  const [response, outcome] = await Promise.all([
    send(photoUpdate({ fileId: "race-photo" })),
    recordCheckIn(db, bucket, {
      userId: "alex",
      challengeId,
      note: "From web",
      image: PNG,
      now: new Date(),
    }),
  ]);
  assert.equal(response.status, 204);
  assert.equal(checkInCount(db), 1);
  assert.equal(bucket.objects.size, 1);
  assert.ok(outcome.ok || outcome.code === "already_checked_in");
  assert.equal(interactionCount(db), 0);
});

await test("disconnecting Telegram removes interactions and stale callbacks do not save", async (t) => {
  const { db, api, send } = setup(t);
  const linked = await link(db);
  const challengeId = addChallenge(db, { name: "Reading" });
  join(db, challengeId, "alex");

  await send(textUpdate("/checkin"));
  const skip = api.messages.at(-1).reply_markup.inline_keyboard[0][0];
  assert.equal(interactionCount(db), 1);
  assert.equal(await disconnectLink(db, { provider: "telegram", userId: "alex" }, linked.id), true);
  assert.equal(interactionCount(db), 0);

  assert.equal((await send(callbackUpdate(skip.callback_data))).status, 204);
  assert.equal(api.callbacks.at(-1).text, "Connect Telegram first.");
  assert.equal(checkInCount(db), 0);

  await send(photoUpdate({ fileId: "after-unlink" }));
  assert.match(api.messages.at(-1).text, /Connect Telegram first/);
  assert.equal(checkInCount(db), 0);
});

await test("plain text explains the next step while linked and how to connect while unlinked", async (t) => {
  const { db, api, send } = setup(t);

  await send(textUpdate("hello"));
  assert.match(api.messages.at(-1).text, /I can help you connect or disconnect Telegram/);
  assert.equal(interactionCount(db), 0);

  await link(db);
  await send(textUpdate("hello"));
  assert.match(api.messages.at(-1).text, /Send \/checkin or a photo to check in/);
  assert.equal(interactionCount(db), 0);
  assert.equal(checkInCount(db), 0);
});

await test("pending selection prompts finish or cancel and rejects stale skip taps", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const walking = addChallenge(db, { name: "Walking" });
  join(db, walking, "alex");
  const reading = addChallenge(db, { name: "Reading" });
  join(db, reading, "alex");
  api.addFile("pending-photo", JPEG);

  await send(textUpdate("/checkin"));
  const picker = api.messages.at(-1);
  assert.equal(picker.text, "Which Challenge do you want to check in to?");
  const interactionId = picker.reply_markup.inline_keyboard[0][0].callback_data.split(":")[1];

  await send(textUpdate("/checkin"));
  assert.equal(api.messages.at(-1).text, "Finish choosing a Challenge or send /cancel.");

  const downloadsBefore = api.downloads.length;
  await send(photoUpdate({ fileId: "pending-photo" }));
  assert.equal(api.messages.at(-1).text, "Finish choosing a Challenge or send /cancel.");
  assert.equal(api.downloads.length, downloadsBefore);

  await send(callbackUpdate(`skip:${String(interactionId)}`, { id: "stale-skip" }));
  assert.equal(api.callbacks.at(-1).text, "That selection is not valid.");
  assert.equal(interactionCount(db), 1);

  await send(textUpdate("/cancel"));
  assert.equal(api.messages.at(-1).text, "Cancelled.");
  assert.equal(interactionCount(db), 0);

  await send(photoUpdate({ fileId: "pending-photo" }));
  const photoPicker = api.messages.at(-1);
  assert.equal(photoPicker.text, "Which Challenge is this for?");
  assert.equal(interactionCount(db), 1);

  await send(photoUpdate({ fileId: "pending-photo" }));
  assert.equal(api.messages.at(-1).text, "Finish choosing a Challenge or send /cancel.");
  await send(textUpdate("/checkin"));
  assert.equal(api.messages.at(-1).text, "Finish choosing a Challenge or send /cancel.");
  assert.equal(api.downloads.length, downloadsBefore);
  assert.equal(checkInCount(db), 0);
});

await test("a pending required Challenge keeps earlier-day photos out and accepts a new photo", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Walking", attachmentRequired: true });
  join(db, challengeId, "alex");
  api.addFile("pending-walk", JPEG);

  await send(textUpdate("/checkin"));
  assert.equal(interactionCount(db), 1);

  const oldDate = Math.floor(Date.now() / 1000) - 2 * 24 * 60 * 60;
  await send(photoUpdate({ fileId: "pending-walk", date: oldDate }));
  assert.equal(api.messages.at(-1).text, "That photo is from an earlier day. Send a new one.");
  assert.equal(api.downloads.length, 0);
  assert.equal(interactionCount(db), 1);
  assert.equal(checkInCount(db), 0);

  await send(photoUpdate({ fileId: "pending-walk" }));
  assert.equal(checkInCount(db), 1);
  assert.equal(interactionCount(db), 0);
  assert.match(api.messages.at(-1).rich_message.markdown, /Checked in for Walking/);
});

await test("picker taps for a deleted Challenge explain and clear the interaction", async (t) => {
  const { db, bucket, api, send } = setup(t);
  await link(db);
  const walking = addChallenge(db, { name: "Walking" });
  join(db, walking, "alex");
  const reading = addChallenge(db, { name: "Reading" });
  join(db, reading, "alex");

  await send(textUpdate("/checkin"));
  const pick = api.messages.at(-1).reply_markup.inline_keyboard[0][0];
  assert.equal(pick.text, "Walking");
  db.sqlite.prepare("DELETE FROM challenge WHERE id = ?").run(walking);
  assert.equal(interactionCount(db), 1);

  await send(callbackUpdate(pick.callback_data, { id: "deleted-pick" }));
  assert.equal(api.edits.at(-1).text, "That Challenge is no longer available.");
  assert.equal(interactionCount(db), 0);
  assert.equal(checkInCount(db), 0);
  assert.equal(bucket.objects.size, 0);
});

await test("a failed result edit sends a new message and clears the stale buttons", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Reading", attachmentRequired: false });
  join(db, challengeId, "alex");

  await send(textUpdate("/checkin"));
  const skip = api.messages.at(-1).reply_markup.inline_keyboard[0][0];
  api.fail("editMessageText", 400);
  const editsBefore = api.edits.length;

  const response = await send(callbackUpdate(skip.callback_data, { messageId: 510 }));
  assert.equal(response.status, 204);
  assert.equal(checkInCount(db), 1);
  assert.equal(interactionCount(db), 0);
  assert.equal(api.edits.length, editsBefore);

  assert.match(api.messages.at(-1).rich_message.markdown, /Checked in for Reading/);
  assert.equal(api.markupEdits.at(-1).message_id, 510);
});

await test("a failed callback answer still saves the Check-in and repeats report already used", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Reading", attachmentRequired: false });
  join(db, challengeId, "alex");

  await send(textUpdate("/checkin"));
  const skip = api.messages.at(-1).reply_markup.inline_keyboard[0][0];
  api.fail("answerCallbackQuery", 500);
  const editsBefore = api.edits.length;

  const response = await send(callbackUpdate(skip.callback_data, { id: "answer-fail" }));
  assert.equal(response.status, 204);
  assert.equal(checkInCount(db), 1);
  assert.equal(interactionCount(db), 0);
  assert.equal(api.edits.length, editsBefore + 1);
  assert.match(api.edits.at(-1).rich_message.markdown, /Checked in for Reading/);

  await send(callbackUpdate(skip.callback_data, { id: "answer-fail-retry" }));
  assert.equal(api.callbacks.at(-1).text, "That selection was already used.");
  assert.equal(api.edits.length, editsBefore + 1);
  assert.equal(checkInCount(db), 1);
});

await test("album replies retry after a temporary failure and stay silent after success", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Walking" });
  join(db, challengeId, "alex");
  api.fail("sendMessage", 429);

  const first = photoUpdate({ fileId: "album-retry", mediaGroupId: "album-retry-1" });
  assert.equal((await send(first)).status, 503);
  assert.equal(api.messages.length, 0);
  const retry = photoUpdate({ fileId: "album-retry", mediaGroupId: "album-retry-1" });
  assert.equal((await send(retry)).status, 204);
  assert.equal(api.messages.length, 1);
  assert.equal(api.messages[0].text, "Send one photo at a time.");

  const duplicate = photoUpdate({ fileId: "album-retry", mediaGroupId: "album-retry-1" });
  assert.equal((await send(duplicate)).status, 204);
  assert.equal(api.messages.length, 1);
  assert.equal(checkInCount(db), 0);
});

await test("permanent Telegram delivery errors acknowledge updates without retry", async (t) => {
  const { db, api, send } = setup(t);
  await link(db);
  const challengeId = addChallenge(db, { name: "Reading" });
  join(db, challengeId, "alex");

  api.fail("sendMessage", 403);
  assert.equal((await send(textUpdate("/checkin"))).status, 204);
  assert.equal(checkInCount(db), 0);
});
