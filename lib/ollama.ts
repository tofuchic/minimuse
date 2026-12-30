import { isAbortError } from "@/lib/utils";

export const DEFAULT_ENDPOINT = "http://localhost:11434";

export interface ModelDetails {
  format?: string;
  family?: string;
  families?: string[] | null;
  parameter_size?: string;
  quantization_level?: string;
}

export interface OllamaModel {
  name: string;
  model: string;
  modified_at: string;
  size: number;
  digest: string;
  details?: ModelDetails;
}

export interface RunningModel {
  name: string;
  model: string;
  size: number;
  size_vram: number;
  expires_at: string;
  digest: string;
  context_length?: number;
}

export interface ShowResponse {
  details?: ModelDetails;
  model_info?: Record<string, unknown>;
  parameters?: string;
  template?: string;
  capabilities?: string[];
  license?: string;
  modified_at?: string;
}

export interface PullProgress {
  status: string;
  digest?: string;
  total?: number;
  completed?: number;
}

export interface ChatRequestMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatChunk {
  message?: { role: string; content?: string; thinking?: string };
  done?: boolean;
  error?: string;
  eval_count?: number;
  eval_duration?: number;
  total_duration?: number;
}

export type OllamaErrorKind = "network" | "http";

export class OllamaError extends Error {
  kind: OllamaErrorKind;
  status?: number;

  constructor(kind: OllamaErrorKind, message: string, status?: number) {
    super(message);
    this.name = "OllamaError";
    this.kind = kind;
    this.status = status;
  }
}

/** ユーザー入力のエンドポイントを検証し、`origin` だけの形に正規化する。 */
export function normalizeEndpoint(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

async function call(endpoint: string, path: string, init?: RequestInit) {
  let response: Response;
  try {
    response = await fetch(`${endpoint}${path}`, init);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new OllamaError("network", "Ollamaに接続できませんでした。");
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let message = text;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      message = parsed.error ?? text;
    } catch {
      // JSONでない本文はそのまま使う
    }
    throw new OllamaError(
      "http",
      message || `HTTP ${response.status}`,
      response.status,
    );
  }
  return response;
}

function jsonInit(method: string, body: unknown, signal?: AbortSignal) {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  } satisfies RequestInit;
}

async function* readNdjson<T extends { error?: string }>(
  response: Response,
): AsyncGenerator<T> {
  if (!response.body) throw new OllamaError("network", "レスポンスが空です。");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) {
          const parsed = JSON.parse(line) as T;
          if (parsed.error) throw new OllamaError("http", parsed.error);
          yield parsed;
        }
        newline = buffer.indexOf("\n");
      }
    }
    const rest = buffer.trim();
    if (rest) {
      const parsed = JSON.parse(rest) as T;
      if (parsed.error) throw new OllamaError("http", parsed.error);
      yield parsed;
    }
  } finally {
    reader.releaseLock();
  }
}

export const ollama = {
  async version(endpoint: string, signal?: AbortSignal) {
    const res = await call(endpoint, "/api/version", { signal });
    return ((await res.json()) as { version: string }).version;
  },

  async tags(endpoint: string, signal?: AbortSignal) {
    const res = await call(endpoint, "/api/tags", { signal });
    return ((await res.json()) as { models: OllamaModel[] }).models ?? [];
  },

  async running(endpoint: string, signal?: AbortSignal) {
    const res = await call(endpoint, "/api/ps", { signal });
    return ((await res.json()) as { models: RunningModel[] }).models ?? [];
  },

  async show(endpoint: string, model: string, signal?: AbortSignal) {
    const res = await call(
      endpoint,
      "/api/show",
      jsonInit("POST", { model }, signal),
    );
    return (await res.json()) as ShowResponse;
  },

  async remove(endpoint: string, model: string) {
    await call(endpoint, "/api/delete", jsonInit("DELETE", { model }));
  },

  async *pull(
    endpoint: string,
    model: string,
    signal?: AbortSignal,
  ): AsyncGenerator<PullProgress & { error?: string }> {
    const res = await call(
      endpoint,
      "/api/pull",
      jsonInit("POST", { model, stream: true }, signal),
    );
    yield* readNdjson<PullProgress & { error?: string }>(res);
  },

  async *chat(
    endpoint: string,
    model: string,
    messages: ChatRequestMessage[],
    signal?: AbortSignal,
  ): AsyncGenerator<ChatChunk> {
    const res = await call(
      endpoint,
      "/api/chat",
      jsonInit("POST", { model, messages, stream: true }, signal),
    );
    yield* readNdjson<ChatChunk>(res);
  },
};
