import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export const DEFAULT_TITLE = "新しいチャット";

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  system_prompt TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL DEFAULT '',
  thinking TEXT,
  model TEXT,
  status TEXT NOT NULL DEFAULT 'done',
  error_message TEXT,
  stats TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_by_conversation ON messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const ROLES = new Set(["user", "assistant"]);
const IMPORTABLE_STATUSES = new Set(["done", "error", "stopped"]);
const MAX_IMPORT_CONVERSATIONS = 100_000;
const MAX_IMPORT_MESSAGES = 1_000_000;

function toConversation(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    title: row.title,
    model: row.model,
    systemPrompt: row.system_prompt,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toMessage(row) {
  if (!row) return undefined;
  let stats;
  if (row.stats) {
    try {
      stats = JSON.parse(row.stats);
    } catch {
      stats = undefined;
    }
  }
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    thinking: row.thinking ?? undefined,
    model: row.model ?? undefined,
    status: row.status,
    errorMessage: row.error_message ?? undefined,
    stats,
    createdAt: row.created_at,
  };
}

function toDevice(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    name: row.name,
    userAgent: row.user_agent ?? undefined,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  };
}

function isString(value, max) {
  return typeof value === "string" && value.length <= max;
}

export function openStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dataDir, "minimuse.db"));
  db.exec(SCHEMA);

  const q = {
    listConversations: db.prepare("SELECT * FROM conversations ORDER BY updated_at DESC"),
    getConversation: db.prepare("SELECT * FROM conversations WHERE id = ?"),
    insertConversation: db.prepare(
      "INSERT INTO conversations (id, title, model, system_prompt, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    ),
    touchConversation: db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?"),
    deleteConversation: db.prepare("DELETE FROM conversations WHERE id = ?"),
    listMessages: db.prepare(
      "SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC",
    ),
    getMessage: db.prepare("SELECT * FROM messages WHERE id = ?"),
    insertMessage: db.prepare(
      "INSERT INTO messages (id, conversation_id, role, content, thinking, model, status, error_message, stats, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    deleteMessage: db.prepare("DELETE FROM messages WHERE id = ?"),
    settleStreaming: db.prepare("UPDATE messages SET status = 'stopped' WHERE status = 'streaming'"),
    getSetting: db.prepare("SELECT value FROM settings WHERE key = ?"),
    setSetting: db.prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ),
    insertDevice: db.prepare(
      "INSERT INTO devices (id, name, token_hash, user_agent, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
    ),
    findDevice: db.prepare("SELECT * FROM devices WHERE token_hash = ?"),
    listDevices: db.prepare("SELECT * FROM devices ORDER BY created_at ASC"),
    deleteDevice: db.prepare("DELETE FROM devices WHERE id = ?"),
    touchDevice: db.prepare("UPDATE devices SET last_seen_at = ? WHERE id = ?"),
    countDevices: db.prepare("SELECT COUNT(*) AS count FROM devices"),
    importConversation: db.prepare(
      "INSERT OR IGNORE INTO conversations (id, title, model, system_prompt, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    ),
    importMessage: db.prepare(
      "INSERT OR IGNORE INTO messages (id, conversation_id, role, content, thinking, model, status, error_message, stats, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    allMessages: db.prepare("SELECT * FROM messages ORDER BY created_at ASC, rowid ASC"),
    clearMessages: db.prepare("DELETE FROM messages"),
    clearConversations: db.prepare("DELETE FROM conversations"),
  };

  function transaction(work) {
    db.exec("BEGIN");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function getConversation(id) {
    return toConversation(q.getConversation.get(id));
  }

  function getMessage(id) {
    return toMessage(q.getMessage.get(id));
  }

  const lastSeenWrites = new Map();

  return {
    settleStreamingMessages: () => q.settleStreaming.run().changes,

    listConversations: () => q.listConversations.all().map(toConversation),
    getConversation,
    createConversation({ title, model, systemPrompt }) {
      const now = Date.now();
      const id = crypto.randomUUID();
      q.insertConversation.run(id, title || DEFAULT_TITLE, model ?? "", systemPrompt ?? "", now, now);
      return getConversation(id);
    },
    updateConversation(id, patch) {
      const sets = [];
      const values = [];
      if (patch.title !== undefined) {
        sets.push("title = ?");
        values.push(patch.title);
      }
      if (patch.model !== undefined) {
        sets.push("model = ?");
        values.push(patch.model);
      }
      if (patch.systemPrompt !== undefined) {
        sets.push("system_prompt = ?");
        values.push(patch.systemPrompt);
      }
      if (sets.length > 0) {
        db.prepare(`UPDATE conversations SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
      }
      return getConversation(id);
    },
    touchConversation: (id) => q.touchConversation.run(Date.now(), id),
    deleteConversation: (id) => q.deleteConversation.run(id).changes > 0,

    listMessages: (conversationId) => q.listMessages.all(conversationId).map(toMessage),
    getMessage,
    addMessage({ conversationId, role, content, status, model }) {
      const id = crypto.randomUUID();
      q.insertMessage.run(
        id,
        conversationId,
        role,
        content ?? "",
        null,
        model ?? null,
        status ?? "done",
        null,
        null,
        Date.now(),
      );
      return getMessage(id);
    },
    updateMessage(id, patch) {
      const sets = [];
      const values = [];
      const columns = {
        content: "content",
        thinking: "thinking",
        status: "status",
        errorMessage: "error_message",
        stats: "stats",
        model: "model",
      };
      for (const [key, column] of Object.entries(columns)) {
        if (patch[key] !== undefined) {
          sets.push(`${column} = ?`);
          values.push(patch[key]);
        }
      }
      if (sets.length > 0) {
        db.prepare(`UPDATE messages SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
      }
      return getMessage(id);
    },
    deleteMessage: (id) => q.deleteMessage.run(id).changes > 0,

    getSetting(key) {
      const row = q.getSetting.get(key);
      return row ? row.value : undefined;
    },
    setSetting: (key, value) => q.setSetting.run(key, value),

    countDevices: () => q.countDevices.get().count,
    createDevice({ name, tokenHash, userAgent }) {
      const now = Date.now();
      const id = crypto.randomUUID();
      q.insertDevice.run(id, name, tokenHash, userAgent ?? null, now, now);
      return toDevice(q.findDevice.get(tokenHash));
    },
    findDeviceByTokenHash: (tokenHash) => toDevice(q.findDevice.get(tokenHash)),
    listDevices: () => q.listDevices.all().map(toDevice),
    deleteDevice: (id) => q.deleteDevice.run(id).changes > 0,
    touchDevice(id) {
      const now = Date.now();
      if (now - (lastSeenWrites.get(id) ?? 0) < 60_000) return;
      lastSeenWrites.set(id, now);
      q.touchDevice.run(now, id);
    },

    exportAll: () => ({
      app: "minimuse",
      version: 1,
      exportedAt: Date.now(),
      conversations: q.listConversations.all().map(toConversation),
      messages: q.allMessages.all().map(toMessage),
    }),

    importAll(payload) {
      const conversations = payload?.conversations;
      const messages = payload?.messages;
      if (!Array.isArray(conversations) || !Array.isArray(messages)) return null;
      if (conversations.length > MAX_IMPORT_CONVERSATIONS || messages.length > MAX_IMPORT_MESSAGES) {
        return null;
      }

      return transaction(() => {
        const knownIds = new Set();
        let importedConversations = 0;
        let importedMessages = 0;
        const now = Date.now();

        for (const item of conversations) {
          if (!item || !isString(item.id, 100) || !isString(item.title, 500)) continue;
          knownIds.add(item.id);
          const result = q.importConversation.run(
            item.id,
            item.title,
            isString(item.model, 200) ? item.model : "",
            isString(item.systemPrompt, 20_000) ? item.systemPrompt : "",
            Number.isFinite(item.createdAt) ? item.createdAt : now,
            Number.isFinite(item.updatedAt) ? item.updatedAt : now,
          );
          importedConversations += Number(result.changes);
        }

        for (const item of messages) {
          if (!item || !isString(item.id, 100) || !knownIds.has(item.conversationId)) continue;
          if (!ROLES.has(item.role) || !isString(item.content, 1_000_000)) continue;
          const status = IMPORTABLE_STATUSES.has(item.status) ? item.status : "stopped";
          const result = q.importMessage.run(
            item.id,
            item.conversationId,
            item.role,
            item.content,
            isString(item.thinking, 1_000_000) ? item.thinking : null,
            isString(item.model, 200) ? item.model : null,
            status,
            isString(item.errorMessage, 5_000) ? item.errorMessage : null,
            item.stats && typeof item.stats === "object" ? JSON.stringify(item.stats) : null,
            Number.isFinite(item.createdAt) ? item.createdAt : now,
          );
          importedMessages += Number(result.changes);
        }

        return { conversations: importedConversations, messages: importedMessages };
      });
    },

    deleteAllChats() {
      transaction(() => {
        q.clearMessages.run();
        q.clearConversations.run();
      });
    },

    close: () => db.close(),
  };
}
