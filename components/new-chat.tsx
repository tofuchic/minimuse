"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChatComposer } from "@/components/chat-composer";
import { ModelSelect } from "@/components/model-select";
import { createConversation, deleteConversation, sendMessage } from "@/lib/chat-engine";
import { connectionProblem, useAgentStatus, useDefaultModel, useModels } from "@/lib/use-agent";

const STARTERS = [
  "今週のタスクを整理するための質問をしてください",
  "この文章を丁寧なビジネスメールに書き直して",
  "家計の見直しで最初に確認すべき項目は?",
];

export function NewChat() {
  const router = useRouter();
  const { connection, state } = useAgentStatus();
  const { models } = useModels();
  const { defaultModel, setDefaultModel } = useDefaultModel();
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const installedNames = models.map((model) => model.name);
  const fallback = installedNames.includes(defaultModel) ? defaultModel : (installedNames[0] ?? "");
  const model = picked ?? fallback;

  const problem = connectionProblem(state);
  const disabledReason =
    problem ?? (!model ? "利用できるモデルがありません。「モデル管理」で取得してください。" : null);

  async function handleSend() {
    const text = draft.trim();
    if (!text || !model || !connection || sending) return;
    setSending(true);
    setError(null);
    let createdId: string | null = null;
    try {
      const conversation = await createConversation(connection, model);
      createdId = conversation.id;
      await sendMessage(connection, conversation.id, text);
      void setDefaultModel(model).catch(() => {});
      router.push(`/chat/${conversation.id}`);
    } catch (caught) {
      if (createdId) await deleteConversation(connection, createdId).catch(() => {});
      setError(caught instanceof Error ? caught.message : "送信に失敗しました。");
      setSending(false);
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 py-10">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">
            あなたのMac miniの中だけで動くチャット
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
            このページはVercelから配信されるただの画面です。会話の保存もモデルへの問い合わせも、Tailscaleの閉じたネットワークの先にある、あなたのMac miniの中で完結します。
          </p>
        </div>

        {problem && state !== "unconfigured" ? (
          <div role="status" className="rounded-md border border-warning/50 bg-card p-3 text-sm leading-relaxed">
            {problem}
            <Link href="/settings" className="ml-1 text-primary underline underline-offset-2">
              接続の設定を見る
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

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSend={() => void handleSend()}
        disabledReason={disabledReason}
        generating={false}
      />
    </div>
  );
}
