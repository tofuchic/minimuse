import Dexie, { type EntityTable } from "dexie";

export type MessageRole = "system" | "user" | "assistant";
export type MessageStatus = "streaming" | "done" | "stopped" | "error";

export interface Conversation {
  id: string;
  title: string;
  model: string;
  systemPrompt: string;
  createdAt: number;
  updatedAt: number;
}

export interface MessageStats {
  evalCount: number;
  tokensPerSecond: number;
  totalMs: number;
}

export interface Message {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  thinking?: string;
  model?: string;
  status?: MessageStatus;
  errorMessage?: string;
  stats?: MessageStats;
  createdAt: number;
}

export interface Setting {
  key: string;
  value: unknown;
}

class MinimuseDB extends Dexie {
  conversations!: EntityTable<Conversation, "id">;
  messages!: EntityTable<Message, "id">;
  settings!: EntityTable<Setting, "key">;

  constructor() {
    super("minimuse");
    this.version(1).stores({
      conversations: "id, updatedAt",
      messages: "id, conversationId, [conversationId+createdAt]",
      settings: "key",
    });
  }
}

export const db = new MinimuseDB();

export const DEFAULT_CONVERSATION_TITLE = "新しいチャット";

let lastTimestamp = 0;
export function monotonicNow() {
  lastTimestamp = Math.max(Date.now(), lastTimestamp + 1);
  return lastTimestamp;
}

export async function createConversation(input: {
  id: string;
  model: string;
  systemPrompt?: string;
}) {
  const now = monotonicNow();
  const conversation: Conversation = {
    id: input.id,
    title: DEFAULT_CONVERSATION_TITLE,
    model: input.model,
    systemPrompt: input.systemPrompt ?? "",
    createdAt: now,
    updatedAt: now,
  };
  await db.conversations.add(conversation);
  return conversation;
}

export async function deleteConversation(id: string) {
  await db.transaction("rw", db.conversations, db.messages, async () => {
    await db.messages.where("conversationId").equals(id).delete();
    await db.conversations.delete(id);
  });
}

export interface ExportPayload {
  app: "minimuse";
  version: 1;
  exportedAt: string;
  conversations: Conversation[];
  messages: Message[];
}

export async function exportAll(): Promise<ExportPayload> {
  const [conversations, messages] = await Promise.all([
    db.conversations.toArray(),
    db.messages.toArray(),
  ]);
  return {
    app: "minimuse",
    version: 1,
    exportedAt: new Date().toISOString(),
    conversations,
    messages,
  };
}

function isConversation(value: unknown): value is Conversation {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.title === "string" &&
    typeof v.model === "string" &&
    typeof v.createdAt === "number" &&
    typeof v.updatedAt === "number"
  );
}

function isMessage(value: unknown): value is Message {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.conversationId === "string" &&
    typeof v.content === "string" &&
    typeof v.createdAt === "number" &&
    (v.role === "system" || v.role === "user" || v.role === "assistant")
  );
}

export async function importAll(raw: unknown) {
  if (
    typeof raw !== "object" ||
    raw === null ||
    (raw as ExportPayload).app !== "minimuse" ||
    !Array.isArray((raw as ExportPayload).conversations) ||
    !Array.isArray((raw as ExportPayload).messages)
  ) {
    throw new Error("Minimuseのエクスポートファイルではありません。");
  }
  const payload = raw as ExportPayload;
  const conversations = payload.conversations.filter(isConversation).map(
    (c) => ({ ...c, systemPrompt: c.systemPrompt ?? "" }),
  );
  const messages = payload.messages
    .filter(isMessage)
    .map((m) => (m.status === "streaming" ? { ...m, status: "stopped" as const } : m));
  await db.transaction("rw", db.conversations, db.messages, async () => {
    await db.conversations.bulkPut(conversations);
    await db.messages.bulkPut(messages);
  });
  return { conversations: conversations.length, messages: messages.length };
}

export async function deleteAllData() {
  await db.transaction("rw", db.conversations, db.messages, async () => {
    await db.conversations.clear();
    await db.messages.clear();
  });
}
