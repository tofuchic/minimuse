"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { useConnection } from "@/lib/use-ollama";

const LABELS = {
  checking: "確認中",
  connected: "接続中",
  disconnected: "未接続",
} as const;

export function ConnectionBadge({ onNavigate }: { onNavigate?: () => void }) {
  const { endpoint, version, state } = useConnection();
  const host = endpoint.replace(/^https?:\/\//, "");

  return (
    <Link
      href="/settings"
      onClick={onNavigate}
      className="block rounded-md border border-border bg-background p-3 hover:border-primary/50"
    >
      <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
        <span>ブラウザ</span>
        <span
          aria-hidden
          className={cn(
            "h-px flex-1",
            state === "connected" ? "bg-success" : "bg-border",
          )}
        />
        <span className="max-w-32 truncate text-foreground">{host}</span>
      </div>
      <div className="mt-2 flex items-center gap-2 text-sm">
        <span
          aria-hidden
          className={cn(
            "size-2 rounded-full",
            state === "connected" && "bg-success",
            state === "checking" && "bg-warning",
            state === "disconnected" && "bg-destructive",
          )}
        />
        <span className="font-medium">Ollama {LABELS[state]}</span>
        {version ? (
          <span className="ml-auto font-mono text-xs text-muted-foreground">
            v{version}
          </span>
        ) : null}
      </div>
    </Link>
  );
}
