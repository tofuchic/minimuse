"use client";

import useSWR, { mutate as globalMutate, type SWRConfiguration } from "swr";
import {
  agentRequest,
  clearConnection,
  useConnectionValue,
  AgentError,
  type Connection,
} from "@/lib/agent-client";
import { stopFollowingAll } from "@/lib/chat-engine";
import type {
  AgentStatus,
  Conversation,
  ConversationDetail,
  DeviceInfo,
  OllamaModel,
  RunningModel,
} from "@/lib/agent-types";

export type ConnectionState =
  | "unconfigured"
  | "checking"
  | "connected"
  | "ollama-down"
  | "unauthorized"
  | "unreachable";

function useAgentSWR<T>(path: string | null, options?: SWRConfiguration<T, AgentError>) {
  const connection = useConnectionValue();
  return useSWR<T, AgentError>(
    connection && path ? [connection.url, path] : null,
    () => agentRequest<T>(connection as Connection, path as string),
    { shouldRetryOnError: false, ...options },
  );
}

export function useAgentStatus() {
  const connection = useConnectionValue();
  const { data, error, mutate } = useAgentSWR<AgentStatus>("/v1/status", {
    refreshInterval: 15_000,
    revalidateOnFocus: true,
  });

  let state: ConnectionState;
  if (connection === undefined) state = "checking";
  else if (connection === null) state = "unconfigured";
  else if (error) state = error.kind === "unauthorized" ? "unauthorized" : "unreachable";
  else if (!data) state = "checking";
  else state = data.ollama.reachable ? "connected" : "ollama-down";

  return {
    connection,
    state,
    status: data,
    ollamaVersion: data?.ollama.version,
    recheck: mutate,
  };
}

/** 入力などをブロックすべき状態なら、利用者向けの説明を返す */
export function connectionProblem(state: ConnectionState): string | null {
  switch (state) {
    case "unconfigured":
      return "Mac miniのエージェントとペアリングしてください。";
    case "unauthorized":
      return "この端末の接続が解除されています。「接続とデータ」から再ペアリングしてください。";
    case "unreachable":
      return "Mac miniのエージェントに届きません。TailscaleがONか(他のVPNはOFF)、エージェントが起動しているか確認してください。";
    case "ollama-down":
      return "Mac mini上のOllamaに接続できません。Ollamaが起動しているか確認してください。";
    default:
      return null;
  }
}

export function useModels() {
  const { data, error, isLoading, mutate } = useAgentSWR<{ models: OllamaModel[] }>("/v1/models", {
    revalidateOnFocus: true,
  });
  return { models: data?.models ?? [], error, isLoading, mutate };
}

export function useRunningModels() {
  const { data, mutate } = useAgentSWR<{ models: RunningModel[] }>("/v1/models/running", {
    refreshInterval: 5_000,
  });
  return { running: data?.models ?? [], mutate };
}

export function useConversations() {
  const { data, error, isLoading } = useAgentSWR<{ conversations: Conversation[] }>(
    "/v1/conversations",
    { refreshInterval: 10_000, revalidateOnFocus: true },
  );
  return { conversations: data?.conversations, error, isLoading };
}

export function useConversationDetail(id: string) {
  return useAgentSWR<ConversationDetail>(`/v1/conversations/${encodeURIComponent(id)}`);
}

export function useDevices() {
  return useAgentSWR<{ devices: DeviceInfo[]; currentDeviceId?: string }>("/v1/devices");
}

export function useDefaultModel() {
  const connection = useConnectionValue();
  const { data, mutate } = useAgentSWR<{ defaultModel?: string }>("/v1/settings");

  async function setDefaultModel(model: string) {
    if (!connection) return;
    await agentRequest(connection, "/v1/settings", {
      method: "PUT",
      body: { defaultModel: model },
    });
    await mutate();
  }

  return { defaultModel: data?.defaultModel ?? "", setDefaultModel };
}

export const listKey = (url: string) => [url, "/v1/conversations"] as const;
export const detailKey = (url: string, id: string) =>
  [url, `/v1/conversations/${encodeURIComponent(id)}`] as const;

/** 接続を解除し、メモリ上のキャッシュと進行中の購読も破棄する */
export async function disconnectAgent(options: { revoke: boolean }) {
  const connection = readCurrentConnection();
  if (options.revoke && connection) {
    try {
      const status = await agentRequest<AgentStatus>(connection, "/v1/status");
      await agentRequest(connection, `/v1/devices/${status.device.id}`, { method: "DELETE" });
    } catch {
      // 到達できない場合でも、この端末側の接続情報は消す
    }
  }
  stopFollowingAll();
  clearConnection();
  await globalMutate(() => true, undefined, { revalidate: false });
}

function readCurrentConnection(): Connection | null {
  try {
    const raw = window.localStorage.getItem("minimuse.connection");
    return raw ? (JSON.parse(raw) as Connection) : null;
  } catch {
    return null;
  }
}
