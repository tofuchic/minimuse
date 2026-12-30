import type { Metadata } from "next";
import { SettingsPanel } from "@/components/settings-panel";

export const metadata: Metadata = { title: "接続とデータ" };

export default function SettingsPage() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">接続とデータ</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            ブラウザと手元のOllamaをつなぎ、チャット履歴をバックアップします。
          </p>
        </div>
        <SettingsPanel />
      </div>
    </div>
  );
}
