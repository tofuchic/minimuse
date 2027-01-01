import type { Metadata } from "next";
import { ModelsPanel } from "@/components/models-panel";

export const metadata: Metadata = { title: "モデル管理" };

export default function ModelsPage() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">モデル管理</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            あなたのPC上のOllamaにあるモデルとバージョンを確認・更新します。
          </p>
        </div>
        <ModelsPanel />
      </div>
    </div>
  );
}
