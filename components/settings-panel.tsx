"use client";

import { Download, Trash2, Upload } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { ConnectionGuide } from "@/components/connection-guide";
import { Button } from "@/components/ui/button";
import { deleteAllData, exportAll, importAll } from "@/lib/db";
import { DEFAULT_ENDPOINT, normalizeEndpoint, ollama } from "@/lib/ollama";
import { useEndpoint } from "@/lib/settings";
import { useConnection } from "@/lib/use-ollama";

type Notice = { tone: "success" | "error"; text: string } | null;

function EndpointForm() {
  const { endpoint, setEndpoint } = useEndpoint();
  const { state, version, recheck } = useConnection();
  const [draft, setDraft] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const value = draft ?? endpoint;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const normalized = normalizeEndpoint(value);
    if (!normalized) {
      setNotice({ tone: "error", text: "http:// または https:// で始まる正しいURLを入力してください。" });
      return;
    }
    try {
      const found = await ollama.version(normalized);
      await setEndpoint(normalized);
      setDraft(null);
      await recheck();
      setNotice({ tone: "success", text: `接続できました(Ollama v${found})。` });
    } catch {
      setNotice({
        tone: "error",
        text: "接続できませんでした。Ollamaの起動と、上記のオリジン許可を確認してください。",
      });
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex items-center gap-2 text-sm" role="status">
        <span
          aria-hidden
          className={
            state === "connected"
              ? "size-2 rounded-full bg-success"
              : state === "checking"
                ? "size-2 rounded-full bg-warning"
                : "size-2 rounded-full bg-destructive"
          }
        />
        {state === "connected"
          ? `接続中(Ollama v${version})`
          : state === "checking"
            ? "確認中…"
            : "未接続"}
      </div>
      <div className="flex flex-wrap gap-2">
        <label htmlFor="endpoint" className="sr-only">
          エンドポイント
        </label>
        <input
          id="endpoint"
          value={value}
          onChange={(event) => setDraft(event.target.value)}
          spellCheck={false}
          className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-3 font-mono text-sm"
        />
        <Button type="submit">接続テストして保存</Button>
        {value !== DEFAULT_ENDPOINT ? (
          <Button variant="outline" onClick={() => setDraft(DEFAULT_ENDPOINT)}>
            初期値に戻す
          </Button>
        ) : null}
      </div>
      {notice ? (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={notice.tone === "error" ? "text-sm text-destructive" : "text-sm text-success"}
        >
          {notice.text}
        </p>
      ) : null}
    </form>
  );
}

function DataManagement() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<Notice>(null);

  async function handleExport() {
    const payload = await exportAll();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `minimuse-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice({
      tone: "success",
      text: `${payload.conversations.length}件のチャットを書き出しました。`,
    });
  }

  async function handleImport(file: File) {
    try {
      const result = await importAll(JSON.parse(await file.text()));
      setNotice({
        tone: "success",
        text: `${result.conversations}件のチャット、${result.messages}件のメッセージを読み込みました。`,
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text: error instanceof Error ? error.message : "読み込みに失敗しました。",
      });
    }
  }

  async function handleDeleteAll() {
    if (!window.confirm("このブラウザに保存されたすべてのチャットを削除しますか？この操作は取り消せません。")) return;
    await deleteAllData();
    setNotice({ tone: "success", text: "すべてのチャットを削除しました。" });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted-foreground">
        チャット履歴はこのブラウザのIndexedDBにだけ保存されています。ブラウザのサイトデータを消去すると失われるため、必要に応じてバックアップを書き出してください。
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
      {notice ? (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={notice.tone === "error" ? "text-sm text-destructive" : "text-sm text-success"}
        >
          {notice.text}
        </p>
      ) : null}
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
      <Section title="エンドポイント">
        <EndpointForm />
      </Section>
      <Section title="Ollamaとの接続手順">
        <ConnectionGuide />
      </Section>
      <Section title="データの管理">
        <DataManagement />
      </Section>
    </div>
  );
}
