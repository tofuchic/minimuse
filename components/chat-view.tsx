"use client";

import { SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChatComposer } from "@/components/chat-composer";
import { MessageItem } from "@/components/message-item";
import { ModelSelect } from "@/components/model-select";
import { useConnectionValue } from "@/lib/agent-client";
import {
  attachToRun,
  regenerate,
  sendMessage,
  stopGeneration,
  updateConversation,
  useLiveRun,
} from "@/lib/chat-engine";
import { connectionProblem, useAgentStatus, useConversationDetail } from "@/lib/use-agent";

export function ChatView({ conversationId }: { conversationId: string }) {
  const connection = useConnectionValue();
  const { state } = useAgentStatus();
  const { data, error } = useConversationDetail(conversationId);
  const liveRun = useLiveRun(conversationId);
  const [draft, setDraft] = useState("");
  const [showSystem, setShowSystem] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const generating = Boolean(liveRun) || data?.generating === true;
  const serverGenerating = data?.generating === true;

  // 別の端末で始めた生成や、再読み込み前の生成にも途中から追従する
  useEffect(() => {
    if (connection && serverGenerating) attachToRun(connection, conversationId);
  }, [connection, conversationId, serverGenerating]);

  const messages = useMemo(
    () =>
      data?.messages.map((message) =>
        liveRun && message.id === liveRun.messageId
          ? {
              ...message,
              content: liveRun.content,
              thinking: liveRun.thinking || undefined,
              status: "streaming" as const,
            }
          : message,
      ),
    [data?.messages, liveRun],
  );

  useEffect(() => {
    const element = scrollRef.current;
    if (element && stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [messages]);

  function handleScroll() {
    const element = scrollRef.current;
    if (!element) return;
    stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
  }

  if (!connection) return null;

  if (error?.status === 404) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm">このチャットはMac miniに保存されていません。</p>
        <Link href="/" className="text-sm text-primary underline underline-offset-2">
          新しいチャットを始める
        </Link>
      </div>
    );
  }

  if (!data) {
    if (error) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="max-w-md text-sm leading-relaxed">
            {connectionProblem(state) ?? error.message}
          </p>
          <Link href="/settings" className="text-sm text-primary underline underline-offset-2">
            接続とデータを開く
          </Link>
        </div>
      );
    }
    return <div className="p-6 text-sm text-muted-foreground">読み込み中…</div>;
  }

  const { conversation } = data;
  const disabledReason =
    connectionProblem(state) ?? (!conversation.model ? "モデルを選択してください。" : null);

  async function handleSend() {
    const text = draft;
    if (!text.trim() || !connection) return;
    setDraft("");
    setSendError(null);
    stickToBottom.current = true;
    try {
      await sendMessage(connection, conversationId, text);
    } catch (caught) {
      setDraft(text);
      setSendError(caught instanceof Error ? caught.message : "送信に失敗しました。");
    }
  }

  async function handleRegenerate() {
    if (!connection) return;
    setSendError(null);
    stickToBottom.current = true;
    try {
      await regenerate(connection, conversationId);
    } catch (caught) {
      setSendError(caught instanceof Error ? caught.message : "再生成に失敗しました。");
    }
  }

  async function handleStop() {
    if (!connection) return;
    try {
      await stopGeneration(connection, conversationId);
    } catch (caught) {
      setSendError(caught instanceof Error ? caught.message : "停止に失敗しました。");
    }
  }

  async function patch(values: Parameters<typeof updateConversation>[2]) {
    if (!connection) return;
    try {
      await updateConversation(connection, conversationId, values);
    } catch (caught) {
      setSendError(caught instanceof Error ? caught.message : "保存に失敗しました。");
    }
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
            if (title && title !== conversation.title) void patch({ title });
          }}
          className="min-w-0 flex-1 truncate rounded bg-transparent px-1 py-1 text-sm font-semibold"
        />
        <ModelSelect
          value={conversation.model}
          disabled={generating}
          onChange={(model) => void patch({ model })}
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
              onBlur={(event) => {
                if (event.target.value !== conversation.systemPrompt) {
                  void patch({ systemPrompt: event.target.value });
                }
              }}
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
                !generating && message.id === lastMessage?.id && message.role === "assistant"
              }
              onRegenerate={() => void handleRegenerate()}
            />
          ))}
        </div>
      </div>

      {sendError ? (
        <p role="alert" className="mx-auto w-full max-w-3xl px-4 pb-2 text-sm text-destructive">
          {sendError}
        </p>
      ) : null}

      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSend={() => void handleSend()}
        onStop={() => void handleStop()}
        generating={generating}
        disabledReason={disabledReason}
      />
    </div>
  );
}
