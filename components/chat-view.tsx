"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChatComposer } from "@/components/chat-composer";
import { MessageItem } from "@/components/message-item";
import { ModelSelect } from "@/components/model-select";
import {
  regenerate,
  sendMessage,
  settleOrphanedMessages,
  stopGeneration,
  useIsGenerating,
} from "@/lib/chat-engine";
import { db } from "@/lib/db";
import { useEndpoint } from "@/lib/settings";
import { useConnection } from "@/lib/use-ollama";

export function ChatView({ conversationId }: { conversationId: string }) {
  const { endpoint } = useEndpoint();
  const { state } = useConnection();
  const generating = useIsGenerating(conversationId);
  const [draft, setDraft] = useState("");
  const [showSystem, setShowSystem] = useState(false);

  const conversation = useLiveQuery(
    async () => (await db.conversations.get(conversationId)) ?? null,
    [conversationId],
  );
  const messages = useLiveQuery(
    () =>
      db.messages.where("conversationId").equals(conversationId).sortBy("createdAt"),
    [conversationId],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  useEffect(() => {
    void settleOrphanedMessages(conversationId);
  }, [conversationId]);

  useEffect(() => {
    const element = scrollRef.current;
    if (element && stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [messages]);

  function handleScroll() {
    const element = scrollRef.current;
    if (!element) return;
    stickToBottom.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 80;
  }

  if (conversation === undefined) {
    return <div className="p-6 text-sm text-muted-foreground">読み込み中…</div>;
  }

  if (conversation === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm">このチャットはこのブラウザに保存されていません。</p>
        <Link href="/" className="text-sm text-primary underline underline-offset-2">
          新しいチャットを始める
        </Link>
      </div>
    );
  }

  const disabledReason =
    state === "disconnected"
      ? "Ollamaに接続できません。「接続とデータ」で設定を確認してください。"
      : !conversation.model
        ? "モデルを選択してください。"
        : null;

  function handleSend() {
    const text = draft;
    if (!text.trim()) return;
    setDraft("");
    stickToBottom.current = true;
    void sendMessage({ conversationId, text, endpoint });
  }

  const lastMessage = messages?.at(-1);

  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-2">
        <input
          key={conversation.title}
          defaultValue={conversation.title}
          aria-label="チャットのタイトル"
          onBlur={(event) => {
            const title = event.target.value.trim();
            if (title && title !== conversation.title) {
              void db.conversations.update(conversationId, { title });
            }
          }}
          className="min-w-0 flex-1 truncate rounded bg-transparent px-1 py-1 text-sm font-semibold"
        />
        <ModelSelect
          value={conversation.model}
          disabled={generating}
          onChange={(model) => void db.conversations.update(conversationId, { model })}
        />
        <button
          type="button"
          onClick={() => setShowSystem((value) => !value)}
          aria-expanded={showSystem}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          システムプロンプト
        </button>
        {showSystem ? (
          <div className="w-full">
            <label htmlFor="system-prompt" className="sr-only">
              システムプロンプト
            </label>
            <textarea
              id="system-prompt"
              key={conversation.id}
              defaultValue={conversation.systemPrompt}
              rows={3}
              placeholder="例: あなたは簡潔に日本語で答えるアシスタントです。"
              onBlur={(event) =>
                void db.conversations.update(conversationId, {
                  systemPrompt: event.target.value,
                })
              }
              className="w-full resize-y rounded-md border border-border bg-background p-2 text-sm"
            />
          </div>
        ) : null}
      </header>

      <div ref={scrollRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
          {messages?.map((message) => (
            <MessageItem
              key={message.id}
              message={message}
              canRegenerate={
                !generating &&
                message.id === lastMessage?.id &&
                message.role === "assistant"
              }
              onRegenerate={() => void regenerate(conversationId, endpoint)}
            />
          ))}
        </div>
      </div>

      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSend={handleSend}
        onStop={() => stopGeneration(conversationId)}
        generating={generating}
        disabledReason={disabledReason}
      />
    </div>
  );
}
