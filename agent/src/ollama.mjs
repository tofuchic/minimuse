const UNREACHABLE_MESSAGE =
  "Ollamaに接続できませんでした。Mac mini上でOllamaが起動しているか確認してください。";

export class OllamaError extends Error {
  constructor(message, { status, unreachable = false } = {}) {
    super(message);
    this.name = "OllamaError";
    this.status = status;
    this.unreachable = unreachable;
  }
}

export function createOllama(baseUrl) {
  async function request(path, { method = "GET", body, signal, timeoutMs } = {}) {
    const signals = [];
    if (signal) signals.push(signal);
    if (timeoutMs) signals.push(AbortSignal.timeout(timeoutMs));

    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: signals.length > 0 ? AbortSignal.any(signals) : undefined,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new OllamaError(UNREACHABLE_MESSAGE, { unreachable: true });
    }

    if (!response.ok) {
      let detail = "";
      try {
        const json = await response.json();
        detail = typeof json.error === "string" ? json.error : "";
      } catch {
        // 本文がJSONでない場合は既定の文言を使う
      }
      throw new OllamaError(detail || `Ollamaがエラーを返しました (${response.status})`, {
        status: response.status,
      });
    }
    return response;
  }

  async function json(path, options) {
    return (await request(path, options)).json();
  }

  async function* ndjson(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          const parsed = JSON.parse(line);
          if (parsed.error) throw new OllamaError(String(parsed.error));
          yield parsed;
        }
      }
      const tail = buffer.trim();
      if (tail) {
        const parsed = JSON.parse(tail);
        if (parsed.error) throw new OllamaError(String(parsed.error));
        yield parsed;
      }
    } finally {
      reader.cancel().catch(() => {});
    }
  }

  return {
    version: () => json("/api/version", { timeoutMs: 4_000 }),
    tags: () => json("/api/tags", { timeoutMs: 10_000 }),
    ps: () => json("/api/ps", { timeoutMs: 10_000 }),
    show: (name) => json("/api/show", { method: "POST", body: { model: name }, timeoutMs: 30_000 }),
    async remove(name) {
      await request("/api/delete", { method: "DELETE", body: { model: name }, timeoutMs: 60_000 });
    },
    async *pull(name, signal) {
      const response = await request("/api/pull", {
        method: "POST",
        body: { model: name, stream: true },
        signal,
      });
      yield* ndjson(response);
    },
    async *chat({ model, messages, signal }) {
      const response = await request("/api/chat", {
        method: "POST",
        body: { model, messages, stream: true },
        signal,
      });
      yield* ndjson(response);
    },
  };
}
