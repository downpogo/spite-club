import { z } from "zod";

const privateChat = z.object({
  type: z.literal("private"),
  id: z.int().positive(),
});

const sender = z.object({
  id: z.int().positive(),
  is_bot: z.literal(false),
  username: z.string().max(64).optional(),
});

const photoSize = z.object({
  file_id: z.string().min(1).max(256),
  file_unique_id: z.string().min(1).max(256),
  file_size: z.int().nonnegative().optional(),
  width: z.int().positive().optional(),
  height: z.int().positive().optional(),
});

const document = z.object({
  file_id: z.string().min(1).max(256),
  file_unique_id: z.string().min(1).max(256),
  mime_type: z.string().max(100).optional(),
  file_size: z.int().nonnegative().optional(),
});

export const telegramMessageSchema = z.object({
  message_id: z.int().positive().optional(),
  date: z.int().positive(),
  chat: privateChat,
  from: sender,
  text: z.string().optional(),
  caption: z.string().optional(),
  photo: z.array(photoSize).min(1).max(20).optional(),
  document: document.optional(),
  media_group_id: z.string().optional(),
  edit_date: z.int().optional(),
});

export const callbackQuerySchema = z.object({
  id: z.string().min(1).max(256),
  from: sender,
  data: z.string().min(1).max(64).optional(),
  message: z.object({
    message_id: z.int().positive(),
    chat: privateChat,
  }),
});

export const telegramUpdateSchema = z.union([
  z.object({ message: telegramMessageSchema }),
  z.object({ callback_query: callbackQuerySchema }),
]);

export type TelegramMessage = z.infer<typeof telegramMessageSchema>;
export type TelegramCallbackQuery = z.infer<typeof callbackQuerySchema>;
export type TelegramUpdate = z.infer<typeof telegramUpdateSchema>;
