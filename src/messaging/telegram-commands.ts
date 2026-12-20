// Telegram displays these in order. Keep the destructive command last.
export const telegramCommands = [
  { command: "start", description: "Check your connection or learn how to link Telegram" },
  { command: "help", description: "Show commands and linking help" },
  { command: "unlink", description: "Disconnect Telegram from Spite Club" },
] as const;
