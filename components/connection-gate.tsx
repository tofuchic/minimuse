"use client";

import type { ReactNode } from "react";
import { ConnectionGuide } from "@/components/connection-guide";
import { PairForm } from "@/components/pair-form";
import { useConnectionValue } from "@/lib/agent-client";

function SetupScreen() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">
            Mac miniのエージェントとペアリングする
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
            このページはVercelから配信される画面だけです。会話の保存とモデルの実行は、手元のMac miniで動くエージェントが行い、このブラウザとはTailscaleの閉じたネットワーク越しにつながります。
          </p>
        </div>
        <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
          <h2 className="mb-4 text-sm font-semibold">ペアリング</h2>
          <PairForm />
        </section>
        <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
          <h2 className="mb-4 text-sm font-semibold">セットアップ手順</h2>
          <ConnectionGuide />
        </section>
      </div>
    </div>
  );
}

export function ConnectionGate({ children }: { children: ReactNode }) {
  const connection = useConnectionValue();
  if (connection === undefined) {
    return <div className="p-6 text-sm text-muted-foreground">読み込み中…</div>;
  }
  if (connection === null) return <SetupScreen />;
  return <>{children}</>;
}
