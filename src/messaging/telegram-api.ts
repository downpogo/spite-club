export type InlineKeyboard = { text: string; callback_data: string }[][];

export type TelegramReply = {
  text: string;
  keyboard?: InlineKeyboard;
};

export type TelegramRichMessage = {
  markdown: string;
};

export type ApiResult<T> = { ok: true; result: T } | { ok: false; retryable: boolean };

export type DownloadResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; code: "too_large" | "failed" };

async function call<T>(token: string, method: string, body: unknown): Promise<ApiResult<T>> {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!response) return { ok: false, retryable: true };
  if (response.status === 429 || response.status >= 500) return { ok: false, retryable: true };
  if (!response.ok) return { ok: false, retryable: false };
  const payload = (await response.json().catch(() => null)) as {
    ok?: boolean;
    result?: T;
  } | null;
  if (!payload?.ok) return { ok: false, retryable: false };
  return { ok: true, result: payload.result as T };
}

export function sendMessage(
  token: string,
  chatId: number | string,
  reply: TelegramReply,
): Promise<ApiResult<{ message_id: number }>> {
  return call<{ message_id: number }>(token, "sendMessage", {
    chat_id: chatId,
    text: reply.text,
    link_preview_options: { is_disabled: true },
    ...(reply.keyboard ? { reply_markup: { inline_keyboard: reply.keyboard } } : {}),
  });
}

export function editMessageText(
  token: string,
  chatId: number | string,
  messageId: number,
  reply: TelegramReply,
): Promise<ApiResult<unknown>> {
  return call<unknown>(token, "editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text: reply.text,
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: reply.keyboard ?? [] },
  });
}

export function sendRichMessage(
  token: string,
  chatId: number | string,
  message: TelegramRichMessage,
): Promise<ApiResult<{ message_id: number }>> {
  return call<{ message_id: number }>(token, "sendRichMessage", {
    chat_id: chatId,
    rich_message: { markdown: message.markdown },
  });
}

export function editRichMessageText(
  token: string,
  chatId: number | string,
  messageId: number,
  message: TelegramRichMessage,
): Promise<ApiResult<unknown>> {
  return call<unknown>(token, "editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    rich_message: { markdown: message.markdown },
    reply_markup: { inline_keyboard: [] },
  });
}

export function clearReplyMarkup(
  token: string,
  chatId: number | string,
  messageId: number,
): Promise<ApiResult<unknown>> {
  return call<unknown>(token, "editMessageReplyMarkup", {
    chat_id: chatId,
    message_id: messageId,
    reply_markup: { inline_keyboard: [] },
  });
}

export function answerCallbackQuery(
  token: string,
  callbackQueryId: string,
  text?: string,
): Promise<ApiResult<true>> {
  return call<true>(token, "answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });
}

export function getFile(
  token: string,
  fileId: string,
): Promise<ApiResult<{ file_path: string; file_size?: number }>> {
  return call<{ file_path: string; file_size?: number }>(token, "getFile", { file_id: fileId });
}

export async function downloadFile(
  token: string,
  filePath: string,
  maxBytes: number,
): Promise<DownloadResult> {
  const response = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`, {
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!response?.ok || !response.body) return { ok: false, code: "failed" };

  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body.cancel().catch(() => undefined);
    return { ok: false, code: "too_large" };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, code: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, code: "failed" };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return { ok: true, bytes };
}
