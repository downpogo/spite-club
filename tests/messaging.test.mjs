import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { runnerImport } from "vite";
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
      return {
        bind(...args) {
          return {
            first: () => stmt.get(...args) ?? null,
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

await test("Telegram ignores groups, verifies the webhook, delivers a code and supports /unlink", async (t) => {
  const db = database(t);
  const env = {
    DB: db,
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
