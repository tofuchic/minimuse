"use client";

import { useSyncExternalStore } from "react";
import {
  DEFAULT_CONVERSATION_TITLE,
  db,
  monotonicNow,
  type MessageStats,
} from "@/lib/db";
import { ollama, OllamaError, type ChatRequestMessage } from "@/lib/ollama";
import { isAbortError, newId } from "@/lib/utils";

const active = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isGenerating(conversationId: string) {
  return active.has(conversationId);
}

export function useIsGenerating(conversationId: string) {
  return useSyncExternalStore(
    subscribe,
    () => active.has(conversationId),
    () => false,
  );
}

export function stopGeneration(conversationId: string) {
  active.get(conversationId)?.abort();
}

const FLUSH_INTERVAL_MS = 80;

async function runCompletion(conversationId: string, endpoint: string) {
  if (active.has(conversationId)) return;
  // 非同期処理に入る前に同期的に確保し、二重実行と孤立メッセージ判定の競合を防ぐ
  const controller = new AbortController();
  active.set(conversationId, controller);
  emit();

  let content = "";
  let thinking = "";
  let lastFlush = 0;
  let stats: MessageStats | undefined;
  let assistantId: string | null = null;

  const flush = () => {
    lastFlush = performance.now();
    return db.messages.update(assistantId!, {
      content,
      thinking: thinking || undefined,
    });
  };

  try {
    const conversation = await db.conversations.get(conversationId);
    if (!conversation) return;

    const history = await db.messages
      .where("conversationId")
      .equals(conversationId)
      .sortBy("createdAt");

    const payload: ChatRequestMessage[] = [];
    if (conversation.systemPrompt.trim()) {
      payload.push({ role: "system", content: conversation.systemPrompt });
    }
    for (const message of history) {
      if (message.status === "error" || !message.content) continue;
      payload.push({ role: message.role, content: message.content });
    }

    assistantId = newId();
    const startedAt = performance.now();
    await db.messages.add({
      id: assistantId,
      conversationId,
      role: "assistant",
      content: "",
      model: conversation.model,
      status: "streaming",
      createdAt: monotonicNow(),
    });

    for await (const chunk of ollama.chat(
      endpoint,
      conversation.model,
      payload,
      controller.signal,
    )) {
      content += chunk.message?.content ?? "";
      thinking += chunk.message?.thinking ?? "";
      if (chunk.done) {
        const evalCount = chunk.eval_count ?? 0;
        const evalSeconds = (chunk.eval_duration ?? 0) / 1e9;
        stats = {
          evalCount,
          tokensPerSecond: evalSeconds > 0 ? evalCount / evalSeconds : 0,
          totalMs: Math.round(performance.now() - startedAt),
        };
      } else if (performance.now() - lastFlush > FLUSH_INTERVAL_MS) {
        await flush();
      }
    }
    await db.messages.update(assistantId, {
      content,
      thinking: thinking || undefined,
      status: "done",
      stats,
    });
  } catch (error) {
    if (isAbortError(error)) {
      if (assistantId) {
        await db.messages.update(assistantId, {
          content,
          thinking: thinking || undefined,
          status: "stopped",
        });
      }
    } else {
      const message =
        error instanceof OllamaError
          ? error.kind === "network"
            ? "Ollamaに接続できませんでした。接続状態を確認してください。"
            : error.message
          : "予期しないエラーが発生しました。";
      if (assistantId) {
        await db.messages.update(assistantId, {
          content,
          thinking: thinking || undefined,
          status: "error",
          errorMessage: message,
        });
      } else {
        await db.messages.add({
          id: newId(),
          conversationId,
          role: "assistant",
          content: "",
          status: "error",
          errorMessage: message,
          createdAt: monotonicNow(),
        });
      }
    }
  } finally {
    active.delete(conversationId);
    emit();
    await db.conversations.update(conversationId, { updatedAt: monotonicNow() });
  }
}

export async function sendMessage(input: {
  conversationId: string;
  text: string;
  endpoint: string;
}) {
  const text = input.text.trim();
  if (!text || active.has(input.conversationId)) return;

  await db.messages.add({
    id: newId(),
    conversationId: input.conversationId,
    role: "user",
    content: text,
    createdAt: monotonicNow(),
  });

  const conversation = await db.conversations.get(input.conversationId);
  if (conversation?.title === DEFAULT_CONVERSATION_TITLE) {
    const title = text.replace(/\s+/g, " ").slice(0, 32);
    await db.conversations.update(input.conversationId, { title });
  }

  await runCompletion(input.conversationId, input.endpoint);
}

export async function regenerate(conversationId: string, endpoint: string) {
  if (active.has(conversationId)) return;
  const messages = await db.messages
    .where("conversationId")
    .equals(conversationId)
    .sortBy("createdAt");
  const last = messages.at(-1);
  if (last?.role === "assistant") await db.messages.delete(last.id);
  await runCompletion(conversationId, endpoint);
}

/** タブを閉じるなどで中断された生成中メッセージを「停止」扱いに戻す。 */
export async function settleOrphanedMessages(conversationId: string) {
  if (active.has(conversationId)) return;
  await db.messages
    .where("conversationId")
    .equals(conversationId)
    .filter((message) => message.status === "streaming")
    .modify({ status: "stopped" });
}
