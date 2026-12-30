"use client";

import { useSyncExternalStore } from "react";
import { mutate } from "swr";
import { agentRequest, agentStream, AgentError, type Connection } from "@/lib/agent-client";
import type { Conversation, ConversationDetail, Message } from "@/lib/agent-types";
import { isAbortError } from "@/lib/utils";

// 生成はMac mini上のエージェントが行い、結果はエージェントのDBに保存される。
// ここでは進行中の生成の「途中経過」だけをメモリに持ち、画面へ流す。
export interface LiveRun {
  messageId: string;
  content: string;
  thinking: string;
}

const liveRuns = new Map<string, LiveRun>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function setLive(conversationId: string, run: LiveRun | undefined) {
  if (run) liveRuns.set(conversationId, run);
  else liveRuns.delete(conversationId);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLiveRun(conversationId: string): LiveRun | undefined {
  return useSyncExternalStore(
    subscribe,
    () => liveRuns.get(conversationId),
    () => undefined,
  );
}

const listKey = (url: string) => [url, "/v1/conversations"] as const;
const detailKey = (url: string, id: string) =>
  [url, `/v1/conversations/${encodeURIComponent(id)}`] as const;

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

async function follow(connection: Connection, conversationId: string, controller: AbortController) {
  const path = `/v1/conversations/${encodeURIComponent(conversationId)}/events`;
  let attempts = 0;
  let finalMessage: Message | undefined;

  while (!controller.signal.aborted && attempts < 30) {
    let finished = false;
    try {
      await agentStream(connection, path, {
        signal: controller.signal,
        onEvent(event, data) {
          if (event === "snapshot") {
            setLive(conversationId, {
              messageId: String(data.messageId ?? ""),
              content: String(data.content ?? ""),
              thinking: String(data.thinking ?? ""),
            });
          } else if (event === "delta") {
            const current = liveRuns.get(conversationId);
            if (current) {
              setLive(conversationId, {
                ...current,
                content: current.content + String(data.content ?? ""),
                thinking: current.thinking + String(data.thinking ?? ""),
              });
            }
          } else if (event === "done") {
            finalMessage = data.message as Message | undefined;
            finished = true;
          } else if (event === "idle") {
            finished = true;
          }
        },
      });
    } catch (error) {
      if (isAbortError(error)) return;
      if (error instanceof AgentError && error.kind !== "network") return;
    }
    if (finished) break;
    attempts += 1;
    await sleep(Math.min(1000 * attempts, 5000), controller.signal);
  }

  const settled = finalMessage;
  if (settled) {
    await mutate(
      detailKey(connection.url, conversationId),
      (current: ConversationDetail | undefined) =>
        current && {
          ...current,
          generating: false,
          messages: current.messages.map((message) => (message.id === settled.id ? settled : message)),
        },
      { revalidate: false },
    );
  }
}

/** 進行中の生成を購読する。すでに購読中なら何もしない。 */
export function attachToRun(connection: Connection, conversationId: string) {
  if (controllers.has(conversationId)) return;
  const controller = new AbortController();
  controllers.set(conversationId, controller);
  void follow(connection, conversationId, controller).finally(async () => {
    controllers.delete(conversationId);
    setLive(conversationId, undefined);
    await mutate(detailKey(connection.url, conversationId));
    await mutate(listKey(connection.url));
  });
}

export function stopFollowingAll() {
  controllers.forEach((controller) => controller.abort());
  controllers.clear();
  liveRuns.clear();
  emit();
}

export async function createConversation(connection: Connection, model: string) {
  const result = await agentRequest<{ conversation: Conversation }>(connection, "/v1/conversations", {
    method: "POST",
    body: { model },
  });
  await mutate(listKey(connection.url));
  return result.conversation;
}

export async function updateConversation(
  connection: Connection,
  conversationId: string,
  patch: Partial<Pick<Conversation, "title" | "model" | "systemPrompt">>,
) {
  await agentRequest(connection, `/v1/conversations/${encodeURIComponent(conversationId)}`, {
    method: "PATCH",
    body: patch,
  });
  await Promise.all([
    mutate(detailKey(connection.url, conversationId)),
    mutate(listKey(connection.url)),
  ]);
}

export async function deleteConversation(connection: Connection, conversationId: string) {
  controllers.get(conversationId)?.abort();
  controllers.delete(conversationId);
  setLive(conversationId, undefined);
  await agentRequest(connection, `/v1/conversations/${encodeURIComponent(conversationId)}`, {
    method: "DELETE",
  });
  await mutate(listKey(connection.url));
}

export async function sendMessage(connection: Connection, conversationId: string, text: string) {
  const result = await agentRequest<{ user: Message; assistant: Message }>(
    connection,
    `/v1/conversations/${encodeURIComponent(conversationId)}/messages`,
    { method: "POST", body: { text } },
  );
  await mutate(
    detailKey(connection.url, conversationId),
    (current: ConversationDetail | undefined) =>
      current && {
        ...current,
        generating: true,
        messages: [...current.messages, result.user, result.assistant],
      },
    { revalidate: false },
  );
  setLive(conversationId, { messageId: result.assistant.id, content: "", thinking: "" });
  attachToRun(connection, conversationId);
  void mutate(listKey(connection.url));
}

export async function regenerate(connection: Connection, conversationId: string) {
  const result = await agentRequest<{ assistant: Message }>(
    connection,
    `/v1/conversations/${encodeURIComponent(conversationId)}/regenerate`,
    { method: "POST" },
  );
  await mutate(
    detailKey(connection.url, conversationId),
    (current: ConversationDetail | undefined) => {
      if (!current) return current;
      const last = current.messages.at(-1);
      const kept = last?.role === "assistant" ? current.messages.slice(0, -1) : current.messages;
      return { ...current, generating: true, messages: [...kept, result.assistant] };
    },
    { revalidate: false },
  );
  setLive(conversationId, { messageId: result.assistant.id, content: "", thinking: "" });
  attachToRun(connection, conversationId);
}

export async function stopGeneration(connection: Connection, conversationId: string) {
  await agentRequest(connection, `/v1/conversations/${encodeURIComponent(conversationId)}/stop`, {
    method: "POST",
  });
}
