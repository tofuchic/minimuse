"use client";

import { ArrowUp, Square } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";

interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  generating?: boolean;
  disabledReason?: string | null;
}

export function ChatComposer({
  value,
  onChange,
  onSend,
  onStop,
  generating = false,
  disabledReason = null,
}: ChatComposerProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const disabled = Boolean(disabledReason);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
  }, [value]);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!generating && !disabled && value.trim()) onSend();
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4">
      <div className="flex items-end gap-2 rounded-xl border border-border bg-card p-2 focus-within:border-primary">
        <label htmlFor="composer" className="sr-only">
          メッセージ
        </label>
        <textarea
          id="composer"
          ref={ref}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          placeholder={disabledReason ?? "メッセージを入力(Enterで送信、Shift+Enterで改行)"}
          className="max-h-52 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
        {generating ? (
          <Button size="icon" variant="outline" onClick={onStop} aria-label="生成を停止">
            <Square className="size-4" aria-hidden />
          </Button>
        ) : (
          <Button
            size="icon"
            onClick={onSend}
            disabled={disabled || !value.trim()}
            aria-label="送信"
          >
            <ArrowUp className="size-4" aria-hidden />
          </Button>
        )}
      </div>
    </div>
  );
}
