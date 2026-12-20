import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { runnerImport } from "vite";
import { configureTelegram } from "../scripts/telegram-config.ts";
import { telegramCommands } from "../src/messaging/telegram-commands.ts";
import {
  beginLink,
  claimLink,
  confirmLink,
  disconnectLink,
  getLink,
} from "../src/messaging/links.ts";

const {
  module: { handleTelegramWebhook },
} = await runnerImport("./src/messaging/telegram.server.ts", { configFile: false });
const provider = "telegram";
const alex = { provider, userId: "alex" };
const sam = { provider, userId: "sam" };
const sender = { provider, externalUserId: "4294967297", displayName: "@alexruns" };
const secret = crypto.randomUUID();

// Run the actual migration and SQL against SQLite with the D1 methods this module uses.
function database(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  for (const file of globSync("drizzle/*/migration.sql").sort()) {
    sqlite.exec(readFileSync(file, "utf8"));
  }
  for (const { userId } of [alex, sam]) {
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

await test("a signed-in User and a private sender must confirm the same request", async (t) => {
  const db = database(t);
  const request = await beginLink(db, alex);
  assert.equal(await beginLink(db, alex), null);
  assert.equal((await confirmLink(db, secret, alex, request.id, "123456")).status, "waiting");
  const code = await claimLink(db, secret, sender, request.token);
  assert.match(code, /^\d{6}$/);
  assert.equal(await claimLink(db, secret, sender, request.token), code);
  assert.equal(
    await claimLink(db, secret, { ...sender, externalUserId: "42" }, request.token),
    null,
  );
  assert.equal((await confirmLink(db, secret, sam, request.id, code)).status, "expired");
  assert.equal(await getLink(db, alex), null);
  const result = await confirmLink(db, secret, alex, request.id, code);
  assert.equal(result.status, "linked");
  assert.equal(result.link.displayName, sender.displayName);
  assert.equal(await claimLink(db, secret, sender, request.token), null);
  assert.equal((await confirmLink(db, secret, alex, request.id, code)).status, "expired");
  assert.equal(await beginLink(db, alex), null);
  assert.equal(await disconnectLink(db, sam, result.link.id), false);
  assert.equal((await getLink(db, alex)).id, result.link.id);
  assert.equal(await disconnectLink(db, alex, result.link.id), true);
  assert.equal(await getLink(db, alex), null);
});

await test("the attempt limit and expiry also reject correct codes", async (t) => {
  const db = database(t);
  const first = await beginLink(db, alex);
  const code = await claimLink(db, secret, sender, first.token);
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 1; i <= 5; i++) {
    assert.equal(
      (await confirmLink(db, secret, alex, first.id, wrong)).status,
      i === 5 ? "expired" : "incorrect",
    );
  }
  assert.equal((await confirmLink(db, secret, alex, first.id, code)).status, "expired");
  const second = await beginLink(db, sam);
  const next = await claimLink(db, secret, sender, second.token);
  db.sqlite.exec("UPDATE messaging_link_request SET created_at=1,expires_at=2");
  assert.equal(await claimLink(db, secret, sender, second.token), null);
  assert.equal((await confirmLink(db, secret, sam, second.id, next)).status, "expired");
});

await test("a provider identity cannot transfer between Users, including racing confirmations", async (t) => {
  const db = database(t);
  const a = await beginLink(db, alex);
  const b = await beginLink(db, sam);
  const codeA = await claimLink(db, secret, sender, a.token);
  const codeB = await claimLink(db, secret, sender, b.token);
  await confirmLink(db, secret, alex, a.id, codeA);
  assert.equal((await confirmLink(db, secret, sam, b.id, codeB)).status, "conflict");
  assert.equal(await getLink(db, sam), null);
  const other = { ...sam, provider: "discord" };
  const r = await beginLink(db, other);
  const code = await claimLink(db, secret, { ...sender, provider: "discord" }, r.token);
  assert.equal((await confirmLink(db, secret, other, r.id, code)).status, "linked");
});

const endpoint = "https://spite.example/api/telegram";

await test("the webhook rejects missing credentials and respects disabled linking", async () => {
  const request = new Request(endpoint, { method: "POST" });
  const env = { TELEGRAM_BOT_USERNAME: "SpiteClubTestBot", TELEGRAM_WEBHOOK_SECRET: secret };
  assert.equal((await handleTelegramWebhook(request, env)).status, 403);
  const disabled = { ...env, TELEGRAM_BOT_USERNAME: "" };
  assert.equal((await handleTelegramWebhook(request, disabled)).status, 404);
});

function botChat(t) {
  const db = database(t);
  const env = {
    DB: db,
    BETTER_AUTH_URL: "https://spite.example",
    TELEGRAM_BOT_USERNAME: "SpiteClubTestBot",
    TELEGRAM_WEBHOOK_SECRET: crypto.randomUUID(),
    TELEGRAM_BOT_TOKEN: "test",
    MESSAGING_LINK_SECRET: secret,
  };
  const messages = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    messages.push(JSON.parse(options.body));
    return Response.json({ ok: true });
  });
  const send = (text, type = "private", header = env.TELEGRAM_WEBHOOK_SECRET) =>
    handleTelegramWebhook(
      new Request(endpoint, {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": header },
        body: JSON.stringify({
          message: {
            date: Math.floor(Date.now() / 1000),
            text,
            from: { is_bot: false, id: 4294967297 },
            chat: { type, id: 4294967297 },
          },
        }),
      }),
      env,
    );
  return { db, send, messages };
}

await test("Telegram ignores groups, verifies the webhook, delivers a code and supports /unlink", async (t) => {
  const { db, send, messages } = botChat(t);
  const { id, token } = await beginLink(db, alex);
  assert.equal((await send(`/start ${token}`, "private", "bad")).status, 403);
  assert.equal((await send(`/start ${token}`, "group")).status, 204);
  assert.equal(messages.length, 0);
  await send(`/start ${token}`);
  const code = messages[0].text.match(/\d{6}/)[0];
  assert.equal((await confirmLink(db, secret, alex, id, code)).status, "linked");
  assert.equal((await getLink(db, alex)).displayName, null);
  await send("/unlink");
  assert.equal(await getLink(db, alex), null);
});

await test("private help lists the menu, explains linking and never discloses a pending code", async (t) => {
  const { db, send, messages } = botChat(t);
  const { token } = await beginLink(db, alex);
  const code = await claimLink(db, secret, sender, token);
  await send("/help", "group");
  await send("/help@SomeoneElseBot");
  assert.equal(messages.length, 0);
  await send("/help@spiteclubTESTbot");
  const help = messages[0].text;
  assert.match(help, /Connect Telegram/);
  assert.match(help, /5 minutes/);
  assert.ok(!help.includes(token) && !help.includes(code));
  for (const { command, description } of telegramCommands) {
    assert.ok(help.includes(`/${command} — ${description}`));
  }
  await send("/start");
  assert.match(messages[1].text, /Connect Telegram/);
  await send("/checkin");
  assert.match(messages[2].text, /\/help/);
  assert.equal(await getLink(db, alex), null);
});

await test("linked help points to web Check-ins and only an explicit /unlink disconnects", async (t) => {
  const { db, send, messages } = botChat(t);
  const { id, token } = await beginLink(db, alex);
  await send(`/start@SpiteClubTestBot ${token}`);
  const code = messages[0].text.match(/\d{6}/)[0];
  await confirmLink(db, secret, alex, id, code);
  await send("/help");
  assert.match(messages[1].text, /is connected/);
  assert.ok(messages[1].text.includes("https://spite.example/challenges"));
  assert.ok(!messages[1].text.includes("Connect Telegram"));
  await send("/unlink@OtherBot");
  await send("/unlink now");
  assert.ok(await getLink(db, alex));
  await send("/unlink@SpiteClubTestBot");
  assert.equal(await getLink(db, alex), null);
});

const menu = {
  username: "SpiteClubTestBot",
  url: "https://spite.example",
  commands: telegramCommands,
};

function botApi(t, overrides = {}) {
  const calls = [];
  let commands = [];
  let webhook = endpoint;
  let allowedUpdates = ["message", "callback_query"];
  const methods = {
    getMe: () => ({ username: menu.username }),
    getWebhookInfo: () => ({ url: webhook, allowed_updates: allowedUpdates }),
    setWebhook: (data) => {
      webhook = data.url;
      if (data.allowed_updates) allowedUpdates = data.allowed_updates;
      return true;
    },
    getMyCommands: () => commands,
    setMyCommands: (data) => {
      commands = data.commands;
      return true;
    },
    ...overrides,
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const method = new URL(url).pathname.split("/").at(-1);
    const data = JSON.parse(options.body);
    calls.push({ method, data });
    return Response.json({ ok: true, result: methods[method](data) });
  });
  return calls;
}

await test("setup registers the webhook and verifies the private menu; deploy skips unchanged commands", async (t) => {
  const calls = botApi(t);
  await configureTelegram(menu, "test", secret);
  const setWebhook = calls.find((call) => call.method === "setWebhook");
  assert.deepEqual(setWebhook.data.allowed_updates, ["message", "callback_query"]);
  assert.equal(setWebhook.data.secret_token, secret);
  const writes = calls.filter((c) => c.method === "setMyCommands");
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].data, {
    commands: telegramCommands,
    scope: { type: "all_private_chats" },
    language_code: "",
  });
  assert.equal(calls.at(-1).method, "getMyCommands");
  calls.length = 0;
  await configureTelegram(menu, "test");
  assert.deepEqual(
    calls.map((c) => c.method),
    ["getMe", "getWebhookInfo", "getMyCommands"],
  );
});

await test("sync removes obsolete commands without changing the webhook", async (t) => {
  const calls = botApi(t);
  const obsolete = { command: "old", description: "Retired command" };
  await configureTelegram({ ...menu, commands: [...telegramCommands, obsolete] }, "test");
  calls.length = 0;
  await configureTelegram(menu, "test");
  assert.deepEqual(
    calls.filter((call) => call.method.startsWith("set")).map((call) => call.method),
    ["setMyCommands"],
  );
  assert.deepEqual(
    calls.find((call) => call.method === "setMyCommands").data.commands,
    telegramCommands,
  );
  assert.equal(await configureTelegram(menu, "test"), "Commands already in sync");
});

await test("a deployment cannot change another site's bot menu or webhook", async (t) => {
  const calls = botApi(t);
  await assert.rejects(configureTelegram({ ...menu, username: "OtherBot" }, "test"), /username/);
  await assert.rejects(
    configureTelegram({ ...menu, url: "https://other.example" }, "test"),
    /another webhook/,
  );
  assert.ok(!calls.some((c) => c.method.startsWith("set")));
});

await test("a deployment waits for explicit webhook setup", async (t) => {
  const calls = botApi(t, { getWebhookInfo: () => ({ url: "" }) });
  await configureTelegram(menu, "test");
  assert.deepEqual(
    calls.map((c) => c.method),
    ["getMe", "getWebhookInfo"],
  );
});

await test("deployment adds callback_query to the existing webhook without moving it", async (t) => {
  const calls = [];
  let allowedUpdates = ["message"];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const method = new URL(url).pathname.split("/").at(-1);
    const data = JSON.parse(options.body);
    calls.push({ method, data });
    if (method === "getMe") return Response.json({ ok: true, result: { username: menu.username } });
    if (method === "getWebhookInfo") {
      return Response.json({
        ok: true,
        result: { url: endpoint, allowed_updates: allowedUpdates },
      });
    }
    if (method === "setWebhook") {
      allowedUpdates = data.allowed_updates;
      return Response.json({ ok: true, result: true });
    }
    if (method === "getMyCommands") {
      return Response.json({ ok: true, result: telegramCommands });
    }
    if (method === "setMyCommands") return Response.json({ ok: true, result: true });
    throw new Error(method);
  });
  assert.equal(await configureTelegram(menu, "test"), "Commands already in sync");
  const setWebhook = calls.find((call) => call.method === "setWebhook");
  assert.ok(setWebhook);
  assert.equal(setWebhook.data.url, endpoint);
  assert.deepEqual(setWebhook.data.allowed_updates, ["message", "callback_query"]);
  assert.equal("secret_token" in setWebhook.data, false);
  assert.ok(!calls.some((call) => call.method === "setMyCommands"));
});

await test("menu sync fails if Telegram returns the wrong command order after updating", async (t) => {
  const calls = botApi(t, { getMyCommands: () => [...telegramCommands].reverse() });
  await assert.rejects(configureTelegram(menu, "test"), /did not confirm/);
  assert.equal(calls.filter((c) => c.method === "setMyCommands").length, 1);
});
