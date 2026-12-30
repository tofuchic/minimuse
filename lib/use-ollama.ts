"use client";

import useSWR from "swr";
import { ollama } from "@/lib/ollama";
import { useEndpoint } from "@/lib/settings";

export type ConnectionState = "checking" | "connected" | "disconnected";

export function useConnection() {
  const { endpoint, ready } = useEndpoint();
  const { data, error, mutate } = useSWR(
    ready ? ([endpoint, "version"] as const) : null,
    ([url]) => ollama.version(url),
    {
      refreshInterval: 15_000,
      shouldRetryOnError: false,
      revalidateOnFocus: true,
    },
  );

  const state: ConnectionState = data
    ? "connected"
    : error
      ? "disconnected"
      : "checking";

  return { endpoint, version: data, state, recheck: mutate };
}

export function useModels() {
  const { endpoint, ready } = useEndpoint();
  const { data, error, isLoading, mutate } = useSWR(
    ready ? ([endpoint, "tags"] as const) : null,
    ([url]) => ollama.tags(url),
    { shouldRetryOnError: false, revalidateOnFocus: true },
  );
  return { models: data ?? [], error, isLoading, mutate };
}

export function useRunningModels() {
  const { endpoint, ready } = useEndpoint();
  const { data, mutate } = useSWR(
    ready ? ([endpoint, "ps"] as const) : null,
    ([url]) => ollama.running(url),
    { refreshInterval: 5_000, shouldRetryOnError: false },
  );
  return { running: data ?? [], mutate };
}
