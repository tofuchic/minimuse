"use client";

import { useMemo, useSyncExternalStore } from "react";
import { isAbortError } from "@/lib/utils";

const STORAGE_KEY = "minimuse.connection";

export interface Connection {
  url: string;
  token: string;
  deviceName: string;
  hostname?: string;
}

// 接続情報(エージェントのURLとこの端末のトークン)だけをブラウザに保存する。
// チャットの内容などのデータは保存しない。
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function parseConnection(raw: string | null): Connection | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Connection>;
    if (typeof value.url === "string" && typeof value.token === "string") {
      return {
        url: value.url,
        token: value.token,
        deviceName: typeof value.deviceName === "string" ? value.deviceName : "",
        hostname: typeof value.hostname === "string" ? value.hostname : undefined,
      };
    }
  } catch {
    // 壊れた値は未接続として扱う
  }
  return null;
}

function notify() {
  listeners.forEach((listener) => listener());
}

export function saveConnection(connection: Connection) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(connection));
  notify();
}

export function clearConnection() {
  window.localStorage.removeItem(STORAGE_KEY);
  notify();
}

/** undefined: 読み込み前(サーバー描画中) / null: 未接続 */
export function useConnectionValue(): Connection | null | undefined {
  const raw = useSyncExternalStore<string | null | undefined>(subscribe, readRaw, () => undefined);
  return useMemo(() => (raw === undefined ? undefined : parseConnection(raw)), [raw]);
}

export type AgentErrorKind = "network" | "unauthorized" | "http";

export class AgentError extends Error {
  kind: AgentErrorKind;
  status?: number;
  code?: string;

  constructor(kind: AgentErrorKind, message: string, details: { status?: number; code?: string } = {}) {
    super(message);
    this.name = "AgentError";
    this.kind = kind;
    this.status = details.status;
    this.code = details.code;
  }
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i;

export function normalizeAgentUrl(input: string): string | null {
  let value = input.trim();
  if (!value) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    value = `${LOCAL_HOST.test(value) ? "http" : "https"}://${value}`;
  }
  try {
    const url = new URL(value);
    const isLocal = LOCAL_HOST.test(url.host);
    if (url.protocol === "https:") return url.origin;
    if (url.protocol === "http:" && isLocal) return url.origin;
    return null;
  } catch {
    return null;
  }
}

export function guessDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Androidの端末";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows PC";
  if (/Linux/.test(ua)) return "Linux PC";
  return "ブラウザ";
}

async function toAgentError(response: Response): Promise<AgentError> {
  let message = `エージェントがエラーを返しました (${response.status})`;
  let code: string | undefined;
  try {
    const json = (await response.json()) as { error?: { message?: string; code?: string } };
    if (json.error?.message) message = json.error.message;
    code = json.error?.code;
  } catch {
    // JSONでない応答は既定の文言を使う
  }
  return new AgentError(response.status === 401 ? "unauthorized" : "http", message, {
    status: response.status,
    code,
  });
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
}

function networkError() {
  return new AgentError(
    "network",
    "Mac miniのエージェントに接続できませんでした。起動状態とネットワーク(VPN)を確認してください。",
  );
}

export async function agentRequest<T>(
  connection: Pick<Connection, "url" | "token">,
  path: string,
  { method = "GET", body, signal }: RequestOptions = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${connection.url}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${connection.token}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
      cache: "no-store",
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw networkError();
  }
  if (!response.ok) throw await toAgentError(response);
  return (await response.json()) as T;
}

interface StreamOptions extends RequestOptions {
  onEvent: (event: string, data: Record<string, unknown>) => void;
}

function dispatchBlock(block: string, onEvent: StreamOptions["onEvent"]) {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith(":")) continue;
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (dataLines.length === 0) return;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
  } catch {
    return;
  }
  onEvent(event, data);
}

export async function agentStream(
  connection: Pick<Connection, "url" | "token">,
  path: string,
  { method = "GET", body, signal, onEvent }: StreamOptions,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${connection.url}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${connection.token}`,
        Accept: "text/event-stream",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
      cache: "no-store",
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw networkError();
  }
  if (!response.ok) throw await toAgentError(response);
  if (!response.body) throw networkError();

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (error) {
        if (isAbortError(error)) throw error;
        throw networkError();
      }
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        dispatchBlock(block, onEvent);
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

interface PairResponse {
  token: string;
  device: { id: string; name: string };
  agent: { version: string; hostname: string };
}

export async function pairWithAgent(rawUrl: string, code: string, deviceName: string) {
  const url = normalizeAgentUrl(rawUrl);
  if (!url) {
    throw new AgentError(
      "http",
      "URLが正しくありません。https:// で始まるエージェントのURL(例: https://mac-mini.tailnet-name.ts.net)を入力してください。",
    );
  }

  let response: Response;
  try {
    response = await fetch(`${url}/v1/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, deviceName }),
      cache: "no-store",
    });
  } catch {
    throw new AgentError(
      "network",
      "エージェントに届きませんでした。次の点を確認してください: ① Mac miniでエージェントが起動している ② スマホのTailscaleがONで、他のVPNがOFF ③ URLが正しい ④ エージェントの --origin にこのサイトのURLを指定している",
    );
  }
  if (!response.ok) throw await toAgentError(response);

  const result = (await response.json()) as PairResponse;
  const connection: Connection = {
    url,
    token: result.token,
    deviceName: result.device.name,
    hostname: result.agent.hostname,
  };
  saveConnection(connection);
  return connection;
}
