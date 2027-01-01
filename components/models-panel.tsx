"use client";

import { Download, RefreshCw, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { agentRequest, agentStream } from "@/lib/agent-client";
import type { ModelDetails, OllamaModel, PullProgress } from "@/lib/agent-types";
import {
  connectionProblem,
  useAgentStatus,
  useDefaultModel,
  useModels,
  useRunningModels,
} from "@/lib/use-agent";
import { formatBytes, formatDate, isAbortError } from "@/lib/utils";

interface PullState {
  model: string;
  status: string;
  percent: number | null;
}

function compareVersions(a: string, b: string) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function useLatestOllama() {
  return useSWR(
    "latest-ollama",
    async () => {
      const response = await fetch("https://api.github.com/repos/ollama/ollama/releases/latest");
      if (!response.ok) throw new Error("取得に失敗しました");
      const json = (await response.json()) as { tag_name: string; html_url: string };
      return { version: json.tag_name.replace(/^v/, ""), url: json.html_url };
    },
    { revalidateOnFocus: false, shouldRetryOnError: false, dedupingInterval: 3_600_000 },
  );
}

function ServerVersionCard() {
  const { ollamaVersion, state } = useAgentStatus();
  const { data: latest, error, isLoading } = useLatestOllama();
  const outdated = ollamaVersion && latest ? compareVersions(ollamaVersion, latest.version) < 0 : false;

  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <h2 className="text-sm font-semibold">Mac miniのOllamaのバージョン</h2>
      <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">インストール済み</dt>
          <dd className="font-mono">
            {ollamaVersion ? `v${ollamaVersion}` : state === "checking" ? "確認中…" : "未接続"}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">最新リリース</dt>
          <dd className="font-mono">
            {latest ? `v${latest.version}` : isLoading ? "確認中…" : error ? "取得できません" : "-"}
          </dd>
        </div>
      </dl>
      {outdated && latest ? (
        <p className="mt-3 text-sm">
          新しいバージョンがあります。
          <a
            href={latest.url}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-1 text-primary underline underline-offset-2"
          >
            リリースノートを見る
          </a>
          (更新はMac miniのメニューバーのOllamaから行えます)
        </p>
      ) : ollamaVersion && latest ? (
        <p className="mt-3 text-sm text-muted-foreground">最新の状態です。</p>
      ) : null}
    </section>
  );
}

function ModelDetail({ name }: { name: string }) {
  const { connection } = useAgentStatus();
  const { data, error } = useSWR(
    connection ? ([connection.url, "show", name] as const) : null,
    () =>
      agentRequest<ModelDetails>(connection!, "/v1/models/show", {
        method: "POST",
        body: { name },
      }),
    { shouldRetryOnError: false },
  );
  if (error) return <p className="text-sm text-destructive">詳細を取得できませんでした。</p>;
  if (!data) return <p className="text-sm text-muted-foreground">読み込み中…</p>;

  const rows: [string, string | undefined][] = [
    ["ファミリー", data.details?.family],
    ["パラメータ数", data.details?.parameter_size],
    ["量子化", data.details?.quantization_level],
    ["フォーマット", data.details?.format],
    ["機能", data.capabilities?.join(", ")],
  ];

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-mono text-xs">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function ModelsPanel() {
  const { connection, state } = useAgentStatus();
  const { models, mutate: refreshModels } = useModels();
  const { running } = useRunningModels();
  const { defaultModel, setDefaultModel } = useDefaultModel();
  const [pullName, setPullName] = useState("");
  const [pull, setPull] = useState<PullState | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  async function startPull(model: string) {
    const name = model.trim();
    if (!name || pull || !connection) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setActionError(null);
    setPull({ model: name, status: "開始しています", percent: null });
    const layers = new Map<string, { total: number; completed: number }>();
    let streamError: string | null = null;
    try {
      await agentStream(connection, "/v1/models/pull", {
        method: "POST",
        body: { name },
        signal: controller.signal,
        onEvent: (event, data) => {
          if (event === "error") {
            streamError = typeof data.message === "string" ? data.message : "取得に失敗しました。";
            return;
          }
          if (event !== "progress") return;
          const progress = data as unknown as PullProgress;
          if (progress.digest && progress.total) {
            layers.set(progress.digest, {
              total: progress.total,
              completed: progress.completed ?? 0,
            });
          }
          let total = 0;
          let completed = 0;
          layers.forEach((layer) => {
            total += layer.total;
            completed += layer.completed;
          });
          setPull({
            model: name,
            status: progress.status,
            percent: total > 0 ? Math.min(100, (completed / total) * 100) : null,
          });
        },
      });
      if (streamError) {
        setActionError(streamError);
      } else {
        setPullName("");
      }
      await refreshModels();
    } catch (error) {
      if (!isAbortError(error)) {
        setActionError(error instanceof Error ? error.message : "取得に失敗しました。");
      }
    } finally {
      abortRef.current = null;
      setPull(null);
    }
  }

  async function remove(model: OllamaModel) {
    if (!connection) return;
    if (!window.confirm(`モデル「${model.name}」をMac miniから削除しますか？`)) return;
    setActionError(null);
    try {
      await agentRequest(connection, "/v1/models/delete", {
        method: "POST",
        body: { name: model.name },
      });
      await refreshModels();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "削除に失敗しました。");
    }
  }

  const problem = connectionProblem(state);
  if (problem) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm leading-relaxed">
        <p>{problem}</p>
        <Link href="/settings" className="mt-2 inline-block text-primary underline underline-offset-2">
          接続の設定を見る
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <ServerVersionCard />

      <section className="rounded-lg border border-border bg-card p-4">
        <h2 className="text-sm font-semibold">モデルを取得する</h2>
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void startPull(pullName);
          }}
        >
          <label htmlFor="pull-name" className="sr-only">
            モデル名
          </label>
          <input
            id="pull-name"
            value={pullName}
            onChange={(event) => setPullName(event.target.value)}
            placeholder="例: gemma3:4b, qwen3:8b"
            disabled={Boolean(pull)}
            className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-3 font-mono text-sm"
          />
          <Button type="submit" disabled={!pullName.trim() || Boolean(pull)}>
            <Download className="size-4" aria-hidden />
            取得
          </Button>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">
          利用できるモデルは
          <a
            href="https://ollama.com/library"
            target="_blank"
            rel="noopener noreferrer"
            className="mx-1 text-primary underline underline-offset-2"
          >
            Ollamaライブラリ
          </a>
          で確認できます。ダウンロードはMac miniで行われ、ブラウザを閉じても進みます。
        </p>

        {pull ? (
          <div className="mt-4" role="status">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate">
                <span className="font-mono">{pull.model}</span>: {pull.status}
              </span>
              <Button variant="ghost" size="sm" onClick={() => abortRef.current?.abort()}>
                <X className="size-4" aria-hidden />
                中止
              </Button>
            </div>
            <div
              className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pull.percent === null ? undefined : Math.round(pull.percent)}
              aria-label="ダウンロードの進捗"
            >
              <div
                className="h-full bg-primary transition-[width]"
                style={{ width: `${pull.percent ?? 4}%` }}
              />
            </div>
          </div>
        ) : null}
        {actionError ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {actionError}
          </p>
        ) : null}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold">インストール済みモデル({models.length})</h2>
        {models.length === 0 ? (
          <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
            まだモデルがありません。上のフォームから取得してください。
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {models.map((model) => {
              const loaded = running.find((item) => item.name === model.name);
              const isOpen = expanded === model.name;
              return (
                <li key={model.digest + model.name} className="rounded-lg border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="font-mono text-sm font-medium">{model.name}</span>
                    {loaded ? (
                      <span className="rounded-full bg-success/15 px-2 py-0.5 text-xs text-success">
                        メモリ上で稼働中
                      </span>
                    ) : null}
                    {defaultModel === model.name ? (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">既定</span>
                    ) : null}
                    <span className="text-xs text-muted-foreground">
                      {formatBytes(model.size)}
                      {model.details?.parameter_size ? ` / ${model.details.parameter_size}` : ""}
                      {model.details?.quantization_level ? ` / ${model.details.quantization_level}` : ""}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      更新 {formatDate(new Date(model.modified_at).getTime())}
                    </span>
                    <div className="ml-auto flex items-center gap-1">
                      {defaultModel !== model.name ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void setDefaultModel(model.name)}
                        >
                          既定にする
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void startPull(model.name)}
                        disabled={Boolean(pull)}
                      >
                        <RefreshCw className="size-4" aria-hidden />
                        更新
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setExpanded(isOpen ? null : model.name)}
                        aria-expanded={isOpen}
                      >
                        詳細
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => void remove(model)}
                        aria-label={`${model.name}を削除`}
                      >
                        <Trash2 className="size-4 text-destructive" aria-hidden />
                      </Button>
                    </div>
                  </div>
                  {isOpen ? (
                    <div className="mt-3 border-t border-border pt-3">
                      <ModelDetail name={model.name} />
                      <p className="mt-2 font-mono text-xs text-muted-foreground">
                        digest: {model.digest.slice(0, 12)}
                      </p>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
