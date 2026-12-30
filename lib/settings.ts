"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useCallback } from "react";
import { db } from "@/lib/db";
import { DEFAULT_ENDPOINT } from "@/lib/ollama";

export function useSetting<T>(key: string, fallback: T) {
  const result = useLiveQuery(async () => {
    const row = await db.settings.get(key);
    return { value: row?.value as T | undefined };
  }, [key]);

  const set = useCallback(
    (value: T) => db.settings.put({ key, value }),
    [key],
  );

  return {
    value: result?.value ?? fallback,
    ready: result !== undefined,
    set,
  };
}

export function useEndpoint() {
  const { value, ready, set } = useSetting<string>("endpoint", DEFAULT_ENDPOINT);
  return { endpoint: value, ready, setEndpoint: set };
}

export function useDefaultModel() {
  const { value, ready, set } = useSetting<string>("defaultModel", "");
  return { defaultModel: value, ready, setDefaultModel: set };
}
