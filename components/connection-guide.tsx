"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { CodeBlock } from "@/components/ui/code-block";

const noopSubscribe = () => () => {};

function useOrigin() {
  return useSyncExternalStore(
    noopSubscribe,
    () => window.location.origin,
    () => "https://(このサイトのURL)",
  );
}

function Step({ index, title, children }: { index: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-primary font-mono text-xs text-primary-foreground"
      >
        {index}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {children}
      </div>
    </li>
  );
}

export function ConnectionGuide() {
  const origin = useOrigin();

  return (
    <ol className="flex flex-col gap-6">
      <Step index={1} title="Ollamaを起動する">
        <p className="text-sm text-muted-foreground">
          <a
            href="https://ollama.com/download"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-2"
          >
            ollama.com
          </a>
          からインストールして起動します。待ち受けアドレスは初期値のまま(
          <code className="font-mono text-xs">127.0.0.1:11434</code>
          )にしてください。同じPCのブラウザ以外からは到達できません。
        </p>
      </Step>

      <Step index={2} title="このサイトからの接続を許可する">
        <p className="text-sm text-muted-foreground">
          Ollamaは、許可したオリジンのWebページからだけブラウザ経由のリクエストを受け付けます。
          許可するのは下記のこのサイトのオリジンだけにしてください。
        </p>
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium">macOS(Ollamaアプリ)</p>
          <CodeBlock code={`launchctl setenv OLLAMA_ORIGINS "${origin}"`} />
          <p className="text-xs text-muted-foreground">
            実行後、メニューバーのOllamaを終了して起動し直します。
          </p>
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            ターミナルで起動する場合 / Linux / Windows
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-xs font-medium">ターミナルから起動</p>
            <CodeBlock code={`OLLAMA_ORIGINS="${origin}" ollama serve`} />
            <p className="text-xs font-medium">Linux(systemd)</p>
            <CodeBlock
              code={`sudo systemctl edit ollama\n# 開いたエディタに追記\n[Service]\nEnvironment="OLLAMA_ORIGINS=${origin}"\n\nsudo systemctl restart ollama`}
            />
            <p className="text-xs text-muted-foreground">
              Windowsは、環境変数 OLLAMA_ORIGINS にこのオリジンを設定してOllamaを再起動します。
            </p>
          </div>
        </details>
      </Step>

      <Step index={3} title="ブラウザの許可を確認する">
        <p className="text-sm text-muted-foreground">
          Chrome / Edge では、初回接続時に「ローカルネットワーク上のデバイスへのアクセス」を求められることがあります。許可してください。
          SafariはHTTPSページからの<code className="font-mono text-xs">http://localhost</code>
          接続をブロックする場合があるため、Chrome・Edge・Firefox・Braveを推奨します。
        </p>
      </Step>

      <Step index={4} title="別のPCから使う場合(上級)">
        <p className="text-sm text-muted-foreground">
          <code className="font-mono text-xs">OLLAMA_HOST=0.0.0.0</code>
          でLAN全体へ公開したり、ルーターでポートを開放したりしないでください。認証のないOllamaが第三者から操作できる状態になります。
          Mac miniを別のPCから使う場合は、Tailscaleなどの閉じたネットワーク経由で、HTTPSのURLを下の「エンドポイント」に設定する構成を推奨します。
        </p>
      </Step>
    </ol>
  );
}
