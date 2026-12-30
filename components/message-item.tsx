"use client";

import { Check, Copy, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Markdown } from "@/components/markdown";
import type { Message } from "@/lib/agent-types";

interface MessageItemProps {
  message: Message;
  canRegenerate: boolean;
  onRegenerate: () => void;
}

export function MessageItem({ message, canRegenerate, onRegenerate }: MessageItemProps) {
  const [copied, setCopied] = useState(false);

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words text-primary-foreground">
          {message.content}
        </p>
      </div>
    );
  }

  const streaming = message.status === "streaming";

  async function copy() {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="flex flex-col gap-2">
      {message.thinking ? (
        <details className="rounded-md border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          <summary className="cursor-pointer select-none">
            {streaming && !message.content ? "考えています…" : "思考の過程"}
          </summary>
          <p className="mt-2 whitespace-pre-wrap break-words">{message.thinking}</p>
        </details>
      ) : null}

      {message.content ? (
        <Markdown>{message.content}</Markdown>
      ) : streaming && !message.thinking ? (
        <p className="flex items-center gap-1 py-1 text-muted-foreground" role="status">
          <span className="sr-only">応答を生成中</span>
          <span className="typing-dot size-1.5 rounded-full bg-muted-foreground" />
          <span className="typing-dot size-1.5 rounded-full bg-muted-foreground [animation-delay:0.2s]" />
          <span className="typing-dot size-1.5 rounded-full bg-muted-foreground [animation-delay:0.4s]" />
        </p>
      ) : null}

      {message.status === "error" ? (
        <p role="alert" className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive">
          {message.errorMessage ?? "エラーが発生しました。"}
        </p>
      ) : null}
      {message.status === "stopped" ? (
        <p className="text-xs text-muted-foreground">生成を停止しました。</p>
      ) : null}

      {!streaming ? (
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {message.model ? <span className="font-mono">{message.model}</span> : null}
          {message.stats && message.stats.tokensPerSecond > 0 ? (
            <span className="font-mono">
              {message.stats.tokensPerSecond.toFixed(1)} tok/s
            </span>
          ) : null}
          {message.content ? (
            <button
              type="button"
              onClick={copy}
              className="inline-flex items-center gap-1 hover:text-foreground"
            >
              {copied ? (
                <Check className="size-3.5" aria-hidden />
              ) : (
                <Copy className="size-3.5" aria-hidden />
              )}
              {copied ? "コピーしました" : "コピー"}
            </button>
          ) : null}
          {canRegenerate ? (
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1 hover:text-foreground"
            >
              <RefreshCw className="size-3.5" aria-hidden />
              再生成
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
