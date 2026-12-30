"use client";

import { Boxes, MessageSquarePlus, Settings, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ConnectionBadge } from "@/components/connection-badge";
import { useConnectionValue } from "@/lib/agent-client";
import { deleteConversation } from "@/lib/chat-engine";
import { useConversations } from "@/lib/use-agent";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/models", label: "モデル管理", icon: Boxes },
  { href: "/settings", label: "接続とデータ", icon: Settings },
] as const;

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const connection = useConnectionValue();
  const { conversations, error } = useConversations();

  async function remove(id: string, title: string) {
    if (!connection) return;
    if (!window.confirm(`「${title}」を削除しますか？この操作は取り消せません。`)) return;
    try {
      await deleteConversation(connection, id);
      if (pathname === `/chat/${id}`) router.push("/");
    } catch (caught) {
      window.alert(caught instanceof Error ? caught.message : "削除に失敗しました。");
    }
  }

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center gap-2 px-4 pt-4 pb-3">
        <span
          aria-hidden
          className="grid size-7 place-items-center rounded-md bg-primary font-mono text-sm font-semibold text-primary-foreground"
        >
          m
        </span>
        <span className="text-base font-semibold tracking-tight">Minimuse</span>
      </div>

      <div className="px-3">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex h-9 items-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <MessageSquarePlus className="size-4" aria-hidden />
          新しいチャット
        </Link>
      </div>

      <nav aria-label="チャット履歴" className="mt-4 min-h-0 flex-1 overflow-y-auto px-3">
        <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">履歴(Mac miniに保存)</p>
        {error ? (
          <p className="px-2 py-2 text-sm text-muted-foreground">
            履歴を取得できません。接続状態を確認してください。
          </p>
        ) : null}
        {!error && conversations && conversations.length === 0 ? (
          <p className="px-2 py-2 text-sm text-muted-foreground">まだチャットがありません。</p>
        ) : null}
        <ul className="flex flex-col gap-0.5">
          {conversations?.map((conversation) => {
            const href = `/chat/${conversation.id}`;
            const isActive = pathname === href;
            return (
              <li key={conversation.id} className="group relative">
                <Link
                  href={href}
                  onClick={onNavigate}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "block truncate rounded-md py-2 pr-9 pl-2 text-sm hover:bg-muted",
                    isActive && "bg-muted font-medium",
                  )}
                >
                  {conversation.title}
                </Link>
                <button
                  type="button"
                  onClick={() => remove(conversation.id, conversation.title)}
                  aria-label={`「${conversation.title}」を削除`}
                  className="absolute top-1/2 right-1 -translate-y-1/2 rounded p-1.5 text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100 max-md:opacity-100"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="flex flex-col gap-1 border-t border-border px-3 py-3">
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={pathname === href ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted",
              pathname === href && "bg-muted font-medium",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </Link>
        ))}
        <div className="mt-2">
          <ConnectionBadge onNavigate={onNavigate} />
        </div>
        <p className="mt-2 flex items-start gap-1.5 px-1 text-xs leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          チャットはVercelに保存されず、Mac miniのエージェントだけが保持します。
        </p>
      </div>
    </div>
  );
}
