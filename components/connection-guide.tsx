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

function Note({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>;
}

export function ConnectionGuide() {
  const origin = useOrigin();

  return (
    <ol className="flex flex-col gap-6">
      <Step index={1} title="Mac miniでOllamaを起動する">
        <Note>
          <a
            href="https://ollama.com/download"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-2"
          >
            ollama.com
          </a>
          からインストールして起動します。待ち受けは初期値(
          <code className="font-mono text-xs">127.0.0.1:11434</code>
          )のままにしてください。Ollamaの設定変更や外部公開は不要です。
        </Note>
      </Step>

      <Step index={2} title="Mac miniでエージェントを起動する">
        <Note>
          Node.js 22.13以上が必要です。許可するオリジンは、このサイトのものだけを指定します。
          チャット履歴はMac miniの <code className="font-mono text-xs">~/.minimuse</code> に保存されます。
        </Note>
        <CodeBlock
          code={`git clone https://github.com/tofuchic/minimuse.git\ncd minimuse/agent\nnpm start -- --origin ${origin}`}
        />
        <Note>
          起動すると、ターミナルにペアリングコード(XXXX-XXXX)が表示されます。コードは短時間だけ有効で、一度使うと無効になります。
        </Note>
      </Step>

      <Step index={3} title="Tailscaleで、自分の端末からだけ届くようにする">
        <Note>
          Mac miniとスマホに同じアカウントでTailscaleを入れ、管理画面でMagicDNSとHTTPS証明書を有効にします。そのうえで、エージェントのポート(初期値8787)をTailnet内にだけ公開します。
        </Note>
        <CodeBlock code={`tailscale serve --bg 8787\ntailscale serve status`} />
        <Note>
          表示される <code className="font-mono text-xs">https://(Mac miniの名前).(tailnet名).ts.net</code>{" "}
          が、エージェントのURLです。ルーターのポート開放は不要で、インターネットには公開されません。
        </Note>
        <p className="rounded-md border border-warning/50 bg-background p-3 text-sm leading-relaxed">
          <code className="font-mono text-xs">tailscale funnel</code>{" "}
          は、インターネットへ公開する機能なので使わないでください。
        </p>
      </Step>

      <Step index={4} title="スマホやPCのブラウザでペアリングする">
        <Note>
          使うときは、端末のTailscaleをONにして、他のVPN(AdGuard VPNなど)をOFFにします。iOSとAndroidでは、同時に有効にできるVPNが1つだけのためです。
          このページを開き、エージェントのURLとペアリングコードを入力します。
        </Note>
        <Note>
          ブラウザによっては、初回に「ローカルネットワーク上のデバイスへのアクセス」の許可を求められることがあります。その場合は許可してください。
        </Note>
      </Step>

      <Step index={5} title="接続を解除したいとき">
        <Note>
          「接続とデータ」の接続済み端末から、端末ごとに登録を削除できます。削除した端末のトークンは、その場で使えなくなります。端末をなくしたときも、別の端末から同じ操作をしてください。
        </Note>
      </Step>
    </ol>
  );
}
