"use client";

import Link from "next/link";
import { useAgentStatus, type ConnectionState } from "@/lib/use-agent";
import { cn } from "@/lib/utils";

const LABELS: Record<ConnectionState, string> = {
  unconfigured: "未接続",
  checking: "確認中",
  connected: "接続中",
  "ollama-down": "Ollama停止中",
  unauthorized: "再ペアリングが必要",
  unreachable: "エージェントに届きません",
};

function dotClass(state: ConnectionState) {
  if (state === "connected") return "bg-success";
  if (state === "checking" || state === "ollama-down") return "bg-warning";
  if (state === "unconfigured") return "bg-muted-foreground";
  return "bg-destructive";
}

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function ConnectionBadge({ onNavigate }: { onNavigate?: () => void }) {
  const { connection, ollamaVersion, state } = useAgentStatus();
  const host = connection ? (connection.hostname ?? hostOf(connection.url)) : "-";

  return (
    <Link
      href="/settings"
      onClick={onNavigate}
      className="block rounded-md border border-border bg-background p-3 hover:border-primary/50"
    >
      <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
        <span>この端末</span>
        <span
          aria-hidden
          className={cn("h-px flex-1", state === "connected" ? "bg-success" : "bg-border")}
        />
        <span className="max-w-32 truncate text-foreground">{host}</span>
      </div>
      <div className="mt-2 flex items-center gap-2 text-sm">
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full", dotClass(state))} />
        <span className="font-medium">{LABELS[state]}</span>
        {ollamaVersion ? (
          <span className="ml-auto font-mono text-xs text-muted-foreground">
            Ollama v{ollamaVersion}
          </span>
        ) : null}
      </div>
    </Link>
  );
}
