"use client";

import { Download, Trash2, Unplug, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { mutate as globalMutate } from "swr";
import { ConnectionGuide } from "@/components/connection-guide";
import { PairForm } from "@/components/pair-form";
import { Button } from "@/components/ui/button";
import { agentRequest } from "@/lib/agent-client";
import {
  connectionProblem,
  disconnectAgent,
  useAgentStatus,
  useDevices,
  type ConnectionState,
} from "@/lib/use-agent";
import { formatDate } from "@/lib/utils";

type Notice = { tone: "success" | "error"; text: string } | null;

function NoticeText({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <p
      role={notice.tone === "error" ? "alert" : "status"}
      className={notice.tone === "error" ? "text-sm text-destructive" : "text-sm text-success"}
    >
      {notice.text}
    </p>
  );
}

function stateLabel(state: ConnectionState, version?: string) {
  if (state === "connected") return `接続中(Ollama v${version})`;
  if (state === "checking") return "確認中…";
  return connectionProblem(state) ?? "未接続";
}

function ConnectionSection() {
  const { connection, state, ollamaVersion, status } = useAgentStatus();
  const [repairing, setRepairing] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function disconnect() {
    if (
      !window.confirm(
        "この端末の接続を解除しますか？Mac mini側のこの端末の登録も削除されます。チャット履歴はMac miniに残ります。",
      )
    ) {
      return;
    }
    await disconnectAgent({ revoke: true });
  }

  const dotClass =
    state === "connected"
      ? "bg-success"
      : state === "checking" || state === "ollama-down"
        ? "bg-warning"
        : "bg-destructive";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2 text-sm leading-relaxed" role="status">
        <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${dotClass}`} />
        <div className="min-w-0">
          <p>{stateLabel(state, ollamaVersion)}</p>
          {connection ? (
            <p className="font-mono text-xs break-all text-muted-foreground">{connection.url}</p>
          ) : null}
          {status ? (
            <p className="text-xs text-muted-foreground">
              エージェント v{status.agent.version} / {status.agent.hostname} / この端末: {status.device.name}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setRepairing((value) => !value)} aria-expanded={repairing}>
          {state === "unauthorized" ? "再ペアリングする" : "別のエージェントに接続する"}
        </Button>
        <Button variant="destructive" onClick={() => void disconnect()}>
          <Unplug className="size-4" aria-hidden />
          この端末の接続を解除
        </Button>
      </div>

      {repairing ? (
        <div className="rounded-md border border-border bg-background p-4">
          <PairForm
            onPaired={() => {
              setRepairing(false);
              setNotice({ tone: "success", text: "ペアリングしました。" });
            }}
          />
        </div>
      ) : null}
      <NoticeText notice={notice} />
    </div>
  );
}

function DevicesSection() {
  const { data, error, mutate } = useDevices();
  const { connection } = useAgentStatus();
  const [notice, setNotice] = useState<Notice>(null);

  async function revoke(id: string, name: string) {
    if (!connection) return;
    if (!window.confirm(`「${name}」の登録を削除しますか？その端末はすぐに接続できなくなります。`)) return;
    try {
      await agentRequest(connection, `/v1/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
      await mutate();
      setNotice({ tone: "success", text: `「${name}」の登録を削除しました。` });
    } catch (caught) {
      setNotice({
        tone: "error",
        text: caught instanceof Error ? caught.message : "削除に失敗しました。",
      });
    }
  }

  if (error) {
    return <p className="text-sm text-muted-foreground">端末の一覧を取得できません。</p>;
  }
  if (!data) return <p className="text-sm text-muted-foreground">読み込み中…</p>;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted-foreground">
        ペアリング済みの端末です。心当たりのない端末や、なくした端末は削除してください。
      </p>
      <ul className="flex flex-col gap-2">
        {data.devices.map((device) => {
          const isCurrent = device.id === data.currentDeviceId;
          return (
            <li
              key={device.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-background p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {device.name}
                  {isCurrent ? (
                    <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-normal">この端末</span>
                  ) : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  登録 {formatDate(device.createdAt)} / 最終利用 {formatDate(device.lastSeenAt)}
                </p>
              </div>
              {!isCurrent ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void revoke(device.id, device.name)}
                  aria-label={`${device.name}の登録を削除`}
                >
                  <Trash2 className="size-4 text-destructive" aria-hidden />
                  削除
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <NoticeText notice={notice} />
    </div>
  );
}

function DataManagement() {
  const router = useRouter();
  const { connection } = useAgentStatus();
  const fileRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<Notice>(null);

  async function handleExport() {
    if (!connection) return;
    try {
      const payload = await agentRequest<{ conversations?: unknown[] }>(connection, "/v1/export");
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `minimuse-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice({
        tone: "success",
        text: `${payload.conversations?.length ?? 0}件のチャットを書き出しました。`,
      });
    } catch (caught) {
      setNotice({
        tone: "error",
        text: caught instanceof Error ? caught.message : "書き出しに失敗しました。",
      });
    }
  }

  async function handleImport(file: File) {
    if (!connection) return;
    try {
      const body = JSON.parse(await file.text()) as unknown;
      const result = await agentRequest<{ conversations: number; messages: number }>(
        connection,
        "/v1/import",
        { method: "POST", body },
      );
      await globalMutate(() => true);
      setNotice({
        tone: "success",
        text: `${result.conversations}件のチャット、${result.messages}件のメッセージを読み込みました。`,
      });
    } catch (caught) {
      setNotice({
        tone: "error",
        text:
          caught instanceof SyntaxError
            ? "JSONファイルとして読み込めませんでした。"
            : caught instanceof Error
              ? caught.message
              : "読み込みに失敗しました。",
      });
    }
  }

  async function handleDeleteAll() {
    if (!connection) return;
    if (
      !window.confirm("Mac miniに保存されたすべてのチャットを削除しますか？この操作は取り消せません。")
    ) {
      return;
    }
    try {
      await agentRequest(connection, "/v1/data/delete", { method: "POST", body: { confirm: true } });
      await globalMutate(() => true);
      setNotice({ tone: "success", text: "すべてのチャットを削除しました。" });
      router.push("/settings");
    } catch (caught) {
      setNotice({
        tone: "error",
        text: caught instanceof Error ? caught.message : "削除に失敗しました。",
      });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted-foreground">
        チャット履歴はMac miniの <code className="font-mono text-xs">~/.minimuse</code>{" "}
        にだけ保存されています。Vercelやこのブラウザには残りません。必要に応じてバックアップを書き出してください。
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void handleExport()}>
          <Download className="size-4" aria-hidden />
          書き出す(JSON)
        </Button>
        <Button variant="outline" onClick={() => fileRef.current?.click()}>
          <Upload className="size-4" aria-hidden />
          読み込む
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-label="バックアップファイルを選択"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleImport(file);
            event.target.value = "";
          }}
        />
        <Button variant="destructive" onClick={() => void handleDeleteAll()}>
          <Trash2 className="size-4" aria-hidden />
          すべて削除
        </Button>
      </div>
      <NoticeText notice={notice} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
      <h2 className="mb-4 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function SettingsPanel() {
  return (
    <div className="flex flex-col gap-6">
      <Section title="エージェントとの接続">
        <ConnectionSection />
      </Section>
      <Section title="ペアリング済みの端末">
        <DevicesSection />
      </Section>
      <Section title="データの管理">
        <DataManagement />
      </Section>
      <Section title="セットアップ手順">
        <ConnectionGuide />
      </Section>
    </div>
  );
}
