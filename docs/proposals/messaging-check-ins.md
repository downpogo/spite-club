# Telegram Check-ins with or without a photo

**Proposal for review · 20 December 2026.** Start with private Telegram chats. Keep Google sign-in and the existing web Check-in flow.

## What the Participant does

Link Telegram once. Then send a photo directly or use `/checkin` to start without one.

### Start with `/checkin`

Show the joined, active Challenges still due today. Skip the picker for a single active Challenge. Name the selected Challenge and show its Attachment requirement:

- **Optional:** “Reading: Send a photo or tap **Check in without a photo**.” The button completes the Check-in even with no Note. Save `attachmentKey = null`. Skip Telegram file downloads and R2 writes.
- **Required:** “Walking requires a photo. Send one here to check in.” Offer **Cancel** and wait for a photo. Hide the option to skip it.

The command alone never creates a Check-in. The server enforces the rule even if a button is stale or a client bypasses the prompt.

### Start with a photo

The text with the photo becomes the optional Note. No daily command is necessary.

| Situation                               | Bot response                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| No linked account                       | Explain how to connect in Spite Club. Discard the photo reference and ask the User to resend after linking.                  |
| One active, joined Challenge, still due | Save the Check-in and reply: “Checked in for 10,000 Steps · 20 Dec (IST).” Include a link to the Challenge.                  |
| Several active, joined Challenges       | Reply to that photo: “Which Challenge is this for?” Show a button for each one still due, plus **Cancel**. One tap saves it. |
| All active Challenges complete          | “You’ve already checked in for today.” Leave the existing Check-ins unchanged.                                               |
| No active, joined Challenge             | Explain that none are active and link to the Challenge list.                                                                 |

**Count active memberships before filtering out completed Check-ins.** Suppose a Participant already checked in for Walking and sends another photo. If Reading is still due, ask “Check in for Reading?” A repeated Walking photo must never go to the Reading group automatically.

Keep one unfinished interaction per linked private chat. `/cancel` clears it. Expire it after 10 minutes or at midnight IST, whichever comes first. If another photo arrives during selection, ask the Participant to finish or cancel first. Never replace the photo behind a button. Reject albums and unsupported files with instructions to send one photo. Skip group messages and edits.

## Connect two accounts

**First slice: account linking only.** [Doop designs](https://doop.design/c/ipCvfWXLfl?page=o7HpywKKGA) · [Connect prototype](https://doop.design/c/ipCvfWXLfl/proto?page=o7HpywKKGA) · [Disconnect prototype](https://doop.design/c/ipCvfWXLfl/proto?frame=-r3U1JiAoG). The prototype simulates Telegram and verification. This slice needs a private bot webhook and D1. The queue, R2 downloads and bot Check-ins come later.

1. In the [account menu](../../src/components/challenges/app-shell.tsx), the signed-in User selects **Connect Telegram**. Google remains the sign-in method.
2. The website uses the [Better Auth session](../../src/lib/auth.server.ts) to create a five-minute, single-use request in D1. Open `https://t.me/<bot>?start=<random-token>`. Store only the token hash. Keep User IDs and session credentials out of the URL.
3. The User taps **Start** in Telegram. The verified private `/start` update binds the request to `message.from.id`. The bot sends a short verification code.
4. The User enters that code in the original signed-in app. Check the User, expiry, code hash and attempt limit. Consume the request and create the link atomically. A forwarded URL alone cannot link an account.
5. Allow disconnect from the app or `/unlink` in the private chat. Revoke the link and invalidate outstanding choices and jobs. Require explicit disconnect before switching accounts. Retain completed Check-ins.

Use a separate `messaging_link` with a unique link ID, `provider`, `externalUserId` (text), `userId` and `linkedAt`. Enforce uniqueness on both `(provider, externalUserId)` and `(provider, userId)`. Use the sender ID for identity and the chat ID for replies. Never match by username, email or phone number. A link permits only this bot flow. It grants no web session or Admin actions.

### How the link changes

- **Open Telegram:** Create one `messaging_link_request` per User and provider. Replace any previous request. Bind the first valid private sender and a keyed hash of the six-digit code together. Keep the original five-minute expiry. Never log the link token or code.
- **Connect:** Check the signed-in User and request ID. Reject expired requests and limit failed attempts. Use one D1 batch to insert the verified link and remove its request. Reject ownership conflicts without changing an existing link.
- **Manage:** Open **Account menu → Telegram · Linked**. Show the optional `externalDisplayName` from the link. Use “your Telegram account” when the sender has no username.
- **Disconnect:** Select **Disconnect** in the linked account dialog. Confirm in a separate dialog. Delete only the current link and outstanding request for this User and provider. Return the menu to **Connect Telegram**. Reconnecting creates a new link ID.

See the [Drizzle definitions](../../src/db/schema.ts) and [D1 migration](../../drizzle/20261220020623_messaging_links/migration.sql). Both tables reference `user` and cascade on User deletion. Neither depends on a Challenge or a Check-in.

## Run it on Cloudflare

Telegram sends HTTPS requests through [webhooks](https://core.telegram.org/bots/api#setwebhook). Cloudflare invokes a Worker on demand. There is no polling loop or always-on Node.js server to maintain.

```mermaid
flowchart LR
  subgraph Worker[Spite Club Worker]
    Web[Website + Better Auth] --> Core[Shared Check-in code]
    Bot[POST /api/telegram]
    Consumer[Queue handler] --> Core
  end
  Telegram -->|HTTPS| Bot
  Bot <-->|Links and choices| D1
  Bot -->|Job ID| Queue[Cloudflare Queues] --> Consumer
  Consumer <-->|Photos and replies| Telegram
  Core --> D1
  Core --> R2[Private R2 bucket]
```

The [Alchemy stack](../../alchemy.run.ts) runs one Worker. The [Telegram route](../../src/routes/api/telegram.ts) passes requests to a [server-only handler](../../src/messaging/telegram.server.ts). The Worker holds both web and bot secrets. The handler verifies the Telegram secret independently of web sessions. Add one work queue for Check-ins later. Cloudflare supports [both handlers on one Worker](https://developers.cloudflare.com/queues/configuration/javascript-apis/).

### Workers Free budget

[Cloudflare Queues is included in Workers Free](https://developers.cloudflare.com/queues/platform/pricing/). It includes **10,000 operations per day** and retains messages for **24 hours**. Use a Worker consumer and queue only the job ID for each final Check-in attempt. Handle linking, prompts and Challenge selection directly in the webhook.

A small job normally costs three operations: write, read and delete. At 1,000 attempts per day, expect about 3,000 operations before retries. Each retry adds a read. Monitor account usage and leave room for retries and other queues. Workers, D1 and R2 have separate limits.

### Where provider differences belong

The web path resolves the User from a session. The messaging path resolves the User from a verified sender and an active link. Both call the same server-only module. Never expose a public “check in as this User ID” endpoint.

| Module           | Responsibility                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| Provider adapter | Authenticate requests, decode events, acknowledge the platform, fetch bounded media and render replies.             |
| Messaging        | Link accounts, manage choices and cancellations, deduplicate events and schedule work.                              |
| Check-ins        | List active memberships with today's status. Validate and record a Check-in for a trusted User, Challenge and time. |

Proposed adapter interface:

```ts
interface MessagingProvider {
  receive(request: Request, accept: (event: IncomingEvent) => Promise<void>): Promise<Response>;
  readImage(reference: MediaRef, maxBytes: number): Promise<Uint8Array>;
  send(destination: ReplyTarget, reply: Reply): Promise<void>;
}
```

`IncomingEvent` carries a provider, event ID, sender ID, reply target and action such as `photo`, `choose`, `checkInWithoutAttachment` or `cancel`. `Reply` describes an outcome or choices. The adapter owns platform payloads, button formats and acknowledgement deadlines. `accept` resolves after the work is safely recorded. Only implement Telegram now.

For example, [WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/image) can supply a business-scoped sender ID and media ID. [Discord](https://docs.discord.com/developers/interactions/overview) can deliver slash commands and selections over HTTP. Each can use its native controls. Neither needs to imitate Telegram commands or accept unsolicited photos.

### One Check-in, even after retries

1. **Receive.** Check Telegram's `X-Telegram-Bot-Api-Secret-Token` against a separate webhook secret. Rate-limit by sender. Accept private messages and matching callbacks only. Answer callback queries promptly. Use separate bots and secrets for test and production.
2. **Resolve.** Record `(provider, eventId)` in D1, using Telegram's `update_id`. Bind opaque selection tokens to the link ID, chat, specific interaction, allowed choices and Challenge day. Check the callback sender and consume a choice once. Handle these steps before queueing so queue order cannot change the target.
3. **Schedule.** Check the Attachment rule before enqueueing. Persist a valid job with the original link ID, Challenge ID, optional media reference, Note and server receipt time. Queue only the job ID. Await enqueue before returning HTTP success. Return `5xx` for temporary enqueue failures. A repeated update resumes unfinished work with the same job ID.
4. **Validate.** Recheck the original link, membership and current Attachment rule on the server. For a photo, fetch the largest suitable size via `getFile`. Bound the download and [check the bytes](../../src/lib/check-in-image.ts): JPEG, PNG or WebP, up to 5 MiB. Apply the [1,000-character Note limit](../../src/lib/challenge-validation.ts). Never silently drop a failed photo and save without it.
5. **Commit.** Keep the [unique Participant/day index](../../src/db/schema.ts) for races with the web app. Use a stable Check-in ID per job. Condition the insert on the original link still being active. Save the result with the job in a [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch). Confirm the write before reporting success. On ambiguous failures, check D1 before removing any unreferenced R2 object.
6. **Reply.** Retry temporary failures with backoff. If only the reply failed, resend the saved result while the same link is active. A reply can repeat after a network timeout. The Check-in cannot. Monitor failed jobs and alert on exhausted retries. Purge expired requests, media references and temporary Notes. Exclude codes, tokens, download URLs and photo contents from logs.

**Midnight rule:** Use the IST [Challenge day](../../src/lib/challenge-format.ts) when the Worker first receives the final required action. A photo accepted at 23:59 still counts for that day if the queue runs at 00:01. A selection made after midnight for yesterday's photo expires. Reject stale photos from a previous day. Never recalculate the target day on retry.

### Validation errors stop the attempt

Keep the [existing server check](../../src/lib/challenges.functions.ts#L331-L333) in the shared Check-in module. Throw a typed `ATTACHMENT_REQUIRED` error when the Challenge requires an Attachment and none is present. Use the error code to decide what to do. Preserve the web error message.

1. Catch the error and record the rejection. Create no Check-in. Tell the Participant: **“Walking requires a photo. Send one here to check in.”** Keep the selected Challenge until cancellation or expiry.
2. If the webhook catches the error, return `2xx` to Telegram and skip the queue. If the consumer catches it, [acknowledge the message](https://developers.cloudflare.com/queues/configuration/batching-retries/#explicit-acknowledgement-and-retries) with `message.ack()`. Never retry the rejected Check-in. A new photo starts a new attempt.
3. Treat invalid images, duplicate Check-ins and closed Challenges the same way. Give a specific explanation for each. If Telegram cannot deliver the explanation, retry only the reply from the recorded result.
4. Reserve `message.retry({ delaySeconds })` for temporary failures such as network timeouts, rate limits or temporary storage outages. Limit retries to three. Handle each message separately so a failed job cannot repeat another job in the batch.

## Delivery order

1. Review the Doop account flow. Implement linking, verification and disconnect with the two account tables and Telegram webhook. Test expired, forwarded and replayed links.
2. Extract the rules and storage logic from [`createCheckIn`](../../src/lib/challenges.functions.ts). Keep web session lookup and base64 decoding in the web path. Test existing behavior, including [Attachment visibility](../../src/routes/attachments/$.ts), required photos, duplicates and IST dates. Query the exact target date for delayed jobs.
3. Extend the website Worker with a queue, pending choices and event/job records. Before enabling automatic Check-ins, explain who can see each photo and Note. Verify that an optional Check-in succeeds without an image or R2 write. Test a missing required photo before and after enqueue: expect a clear reply, zero Check-ins and zero Check-in retries. Send a valid photo and verify one success. Test stale buttons, concurrent web Check-ins, unlink during processing, failed downloads and repeated delivery.
4. Pilot with the requester. Check that each success appears once in history and standings after refresh. Verify that other Challenges cannot access the image. Track completion time, abandoned choices and failures. Allow disabling Telegram independently of web Check-ins.

See [Telegram and Cloudflare research](../research/telegram-check-ins.md) for platform constraints. The suggested timeouts, private-chat scope and automatic selection rule are product choices for review.
