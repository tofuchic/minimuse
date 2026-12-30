## エージェントスキル

### Issue トラッカー

Issue と仕様は、このリポジトリの GitHub Issues で管理します。すべての操作に `gh` CLI を使用してください。詳細は `docs/agents/issue-tracker.md` を参照してください。

### ドメイン文書

リポジトリルートに置く単一コンテキスト形式のドメイン文書を使用してください。詳細は `docs/agents/domain.md` を参照してください。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
