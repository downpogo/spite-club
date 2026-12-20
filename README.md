# Spite Club

Spite Club helps members keep each other accountable through daily challenges.

- **Admins** create challenges, set start dates and durations, and decide whether check-ins require a photo.
- **Members** browse challenges and join the ones they want to try.
- **Participants** check in each day they meet the goal. They can add a note or attach an image.
- The **leaderboard** ranks participants by total check-ins. Participants can select a name to see that person’s check-in history.

## Telegram account linking

Use **Account menu → Connect Telegram**. Open the bot and tap **Start**. Enter its six-digit code in Spite Club within five minutes. Use **Account menu → Telegram · Linked → Disconnect** or send `/unlink` in private chat to disconnect. Google remains the sign-in method. Telegram Check-ins are a later release.

### Configure a bot

1. Create a bot through [BotFather](https://t.me/BotFather) with `/newbot`. Use separate bots for test and production.
2. Set `TELEGRAM_BOT_USERNAME` without `@` and `TELEGRAM_BOT_TOKEN` in `.env`. Leave the username empty to disable the integration.
3. Run `pnpm telegram:setup` with Node 24 to generate `MESSAGING_LINK_SECRET` and `TELEGRAM_WEBHOOK_SECRET`. Keep these values private and stable per stage.
4. Deploy the Alchemy stack to the intended stage. Copy the website `url` from the deployment output.
5. Run `pnpm telegram:setup https://<website-host>` with that stage’s `.env`. The script checks the bot username, registers `/api/telegram` and syncs the private chat menu. It refuses to replace another webhook.

For development, `pnpm dev` serves the app and webhook on port 1337. Telegram needs public HTTPS to reach the Worker. Run `pnpm test:messaging` for offline tests with SQLite and simulated updates.

### Telegram commands

Send `/start` to check your connection. Send `/help` for linking instructions or a link to your Challenges. `/unlink` disconnects immediately.

Edit the [command list](src/messaging/telegram-commands.ts) and [handler](src/messaging/telegram.server.ts) together. The list supplies the `/help` reply and Telegram menu. To retire a command, remove it from both files. Telegram can still send a typed command after it leaves the menu.

Run `pnpm run deploy --stage prod` to publish changes. When the command list changes, Alchemy replaces the private chat menu after the Worker deploys. It checks the bot username and webhook URL first. Local development and plans do not update Telegram.

Run `pnpm telegram:commands https://<website-host>` to repair menu changes without registering the webhook again. The script manages the fallback menu for private chats. [Chat and language overrides](docs/research/telegram-commands.md) can take precedence.

## Screenshots

<p>
  <img src="docs/screenshots/spite-challenges.png" width="32%" alt="Challenge list with daily goals and check-in status">
  <img src="docs/screenshots/spite-leaderboard.png" width="32%" alt="Leaderboard for the 10,000-step challenge">
  <img src="docs/screenshots/spite-history.png" width="32%" alt="A participant’s check-in history with daily walking notes">
</p>
