"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { guessDeviceName, pairWithAgent } from "@/lib/agent-client";

export function PairForm({ onPaired }: { onPaired?: () => void }) {
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const [deviceName, setDeviceName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await pairWithAgent(url, code.trim().toUpperCase(), deviceName.trim() || guessDeviceName());
      onPaired?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ペアリングに失敗しました。");
    } finally {
      setPending(false);
    }
  }

  const inputClass =
    "h-10 w-full rounded-md border border-border bg-background px-3 text-sm focus-visible:border-primary focus-visible:outline-none";

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="agent-url" className="text-sm font-medium">
          エージェントのURL
        </label>
        <input
          id="agent-url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="https://mac-mini.tailnet-name.ts.net"
          className={`${inputClass} font-mono`}
          required
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="pair-code" className="text-sm font-medium">
          ペアリングコード
        </label>
        <input
          id="pair-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={9}
          placeholder="XXXX-XXXX"
          className={`${inputClass} font-mono tracking-widest uppercase`}
          required
        />
        <p className="text-xs text-muted-foreground">
          エージェントを起動したMac miniのターミナルに表示されます。
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="device-name" className="text-sm font-medium">
          この端末の名前(任意)
        </label>
        <input
          id="device-name"
          value={deviceName}
          onChange={(event) => setDeviceName(event.target.value)}
          placeholder="例: 私のiPhone"
          className={inputClass}
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm leading-relaxed text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending || !url.trim() || !code.trim()} className="self-start">
        {pending ? "接続しています…" : "ペアリングする"}
      </Button>
    </form>
  );
}
