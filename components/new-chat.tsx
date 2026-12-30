"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChatComposer } from "@/components/chat-composer";
import { ModelSelect } from "@/components/model-select";
import { sendMessage } from "@/lib/chat-engine";
import { createConversation } from "@/lib/db";
import { useDefaultModel, useEndpoint } from "@/lib/settings";
import { useConnection, useModels } from "@/lib/use-ollama";
import { newId } from "@/lib/utils";

const STARTERS = [
  "今週のタスクを整理するための質問をしてください",
  "この文章を丁寧なビジネスメールに書き直して",
  "家計の見直しで最初に確認すべき項目は?",
];

export function NewChat() {
  const router = useRouter();
  const { endpoint } = useEndpoint();
  const { state } = useConnection();
  const { models } = useModels();
  const { defaultModel, setDefaultModel } = useDefaultModel();
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const installedNames = models.map((model) => model.name);
  const fallback = installedNames.includes(defaultModel)
    ? defaultModel
    : (installedNames[0] ?? "");
  const model = picked ?? fallback;

  const disabledReason =
    state === "disconnected"
      ? "Ollamaに接続できません。「接続とデータ」で設定を確認してください。"
      : !model
        ? "利用できるモデルがありません。「モデル管理」で取得してください。"
        : null;

  async function handleSend() {
    const text = draft.trim();
    if (!text || !model) return;
    const id = newId();
    await createConversation({ id, model });
    await setDefaultModel(model);
    void sendMessage({ conversationId: id, text, endpoint });
    router.push(`/chat/${id}`);
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 py-10">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">
            あなたのPCの中だけで動くチャット
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
            このページはVercelから配信されるただの画面です。会話もモデルへの問い合わせも、すべてあなたのブラウザと手元のOllamaの間で完結します。
          </p>
        </div>

        {state === "disconnected" ? (
          <div role="status" className="rounded-md border border-warning/50 bg-card p-3 text-sm">
            Ollamaに接続できていません。
            <Link href="/settings" className="ml-1 text-primary underline underline-offset-2">
              接続の設定手順を見る
            </Link>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <ModelSelect value={model} onChange={setPicked} />
        </div>

        <ul className="flex flex-wrap gap-2">
          {STARTERS.map((starter) => (
            <li key={starter}>
              <button
                type="button"
                onClick={() => setDraft(starter)}
                className="rounded-full border border-border bg-card px-3 py-1.5 text-sm hover:border-primary/50"
              >
                {starter}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSend={handleSend}
        disabledReason={disabledReason}
      />
    </div>
  );
}
