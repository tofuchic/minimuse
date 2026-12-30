"use client";

import { useModels } from "@/lib/use-ollama";

interface ModelSelectProps {
  value: string;
  onChange: (model: string) => void;
  disabled?: boolean;
}

export function ModelSelect({ value, onChange, disabled }: ModelSelectProps) {
  const { models, isLoading } = useModels();
  const installed = models.some((model) => model.name === value);

  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">モデル</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled || (models.length === 0 && !value)}
        className="h-9 max-w-56 rounded-md border border-border bg-card px-2 font-mono text-xs disabled:opacity-50"
      >
        {models.length === 0 && !value ? (
          <option value="">{isLoading ? "読み込み中…" : "モデルなし"}</option>
        ) : null}
        {value && !installed ? (
          <option value={value}>{value}(未取得)</option>
        ) : null}
        {models.map((model) => (
          <option key={model.digest + model.name} value={model.name}>
            {model.name}
          </option>
        ))}
      </select>
    </label>
  );
}
