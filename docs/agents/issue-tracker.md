# Issue トラッカー: GitHub

このリポジトリの Issue と仕様は GitHub Issues で管理します。すべての操作に `gh` CLI を使用してください。

## 運用ルール

- **Issue の作成**: `gh issue create --title "..." --body "..."` を実行します。複数行の本文にはヒアドキュメントを使用してください。
- **Issue の閲覧**: `gh issue view <number> --json number,title,body,labels,comments` を実行します。
- **Issue の一覧表示**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` を実行し、必要に応じて `--label` と `--state` で絞り込みます。
- **親 Issue の子 Issue にする**: `gh issue create --parent <parent> ...` を使うか、作成後に `gh issue edit <parent> --add-sub-issue <child>` を実行します（`gh` 2.94 以降）。古い `gh` では `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` を使用します（`<child-db-id>` は後述の**ブロック関係**で使うデータベース ID）。子 Issue 機能が使えない場合は、子 Issue の本文の先頭に `Part of #<parent>` と記載してください。
- **ブロック関係**: GitHub の**ネイティブな Issue 依存関係**を、画面上で確認できる正式な表現として使用します。`gh issue create --blocked-by <n>,<n> ...` または `gh issue edit <child> --add-blocked-by <blocker>` で依存関係を追加します（`gh` 2.94 以降）。古い `gh` では `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>` を使います。`<blocker-db-id>` はブロッカーの数値の**データベース ID**です（`gh api repos/<owner>/<repo>/issues/<n> --jq .id` で取得します。Issue 番号や `node_id` ではありません）。依存関係が使えない場合は、子 Issue の本文の先頭に `Blocked by: #<n>, #<n>` と記載してください。すべてのブロッカーがクローズされると、その Issue は着手可能です。
- **未解決ブロッカーの数を確認**: `gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by` を実行します（未解決のブロッカーのみが対象で、`0` なら着手可能です）。`gh issue view <n> --json blockedBy` にはクローズ済みのブロッカーも含まれるため、次のように絞り込みます: `--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`。
- **Issue へのコメント**: `gh issue comment <number> --body "..."` を実行します。
- **ラベルの追加・削除**: `gh issue edit <number> --add-label "..."` または `--remove-label "..."` を実行します。
- **Issue のクローズ**: まず `gh issue comment <number> --body "..."` で説明を投稿し、その後 `gh issue close <number>` を実行します。すでにクローズ済みの Issue に対して `gh issue close --comment` を実行すると、コメントは追加されませんが終了コードは `0` になります。

`git remote -v` からリポジトリを判定してください。クローン内で `gh` を実行すれば、対象リポジトリは自動で判定されます。

Issue は必ずユーザー自身のリポジトリに作成してください。スキルの配布元である `mattpocock/skills` は、ユーザーが所有している場合を除き、Issue の作成先にしてはいけません。フォークでは `gh` が上流リポジトリを既定にすることがあります。セッション中に初めて `gh issue create` を実行する前に `gh repo view --json nameWithOwner` で対象を確認し、ユーザーのリポジトリではない場合はユーザーに確認してください。

## トリアージ対象としての PR

**PR を依頼受付窓口として扱う: いいえ。** _(このリポジトリで外部からの PR を機能要望として扱う場合は `yes` に変更してください。`/triage` がこの設定を読み取ります。)_

`yes` に設定した場合、PR にも Issue と同様のラベルと状態を適用し、対応する `gh pr` コマンドを使います。

- **PR の閲覧**: `gh pr view <number>` を実行します。続いて `gh pr view <number> --comments` を実行すると、TTY 以外では本文ではなくコメントだけが表示されます。差分は `gh pr diff <number>` で確認します。
- **トリアージ対象の外部 PR 一覧**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'` を実行します。
- **コメント・ラベル変更・クローズ**: `gh pr comment`、`gh pr edit --add-label` / `--remove-label`、`gh pr close` を使います。

GitHub では Issue と PR の番号が共通です。そのため、単独の `#42` がどちらを指すか分からない場合は、まず `gh pr view 42` を実行し、該当する PR がなければ `gh issue view 42` を実行してください。

## スキルから「Issue トラッカーに公開する」と指示された場合

GitHub Issue を作成してください。

## スキルから「関連するチケットを取得する」と指示された場合

上記の**Issue の閲覧**手順に従ってください。

## Wayfinder の運用

`/wayfinder` が使用します。**マップ**は Notes / Decisions-so-far / Fog の本文を持つ単一の Issue で、**子 Issue**をチケットとして扱います。

- **マップ**: `wayfinder:map` ラベルを付け、Notes / Decisions-so-far / Fog の本文を持つ Issue を1件作成します。`gh issue create --label wayfinder:map` を使います。
- **子チケット**: マップに GitHub の子 Issue として関連付けます（前述の**親 Issue の子 Issue にする**を参照）。子 Issue 機能が使えない場合は、マップの本文のタスクリストに子チケットを追加し、子チケットの本文の先頭に `Part of #<map>` と記載します。ラベルは `wayfinder:<type>`（`research` / `prototype` / `grilling` / `task`）です。担当が決まったら、推進役の開発者に割り当てます。
- **ブロック関係**: 「運用ルール」の**ブロック関係**に従います。
- **着手可能なチケットの検索**: マップの未クローズな子 Issue を、未割り当てかつ未解決ブロッカーなしの条件で、マップ上の順序どおりに列挙します。先頭のチケットを選びます。`gh api --paginate repos/{owner}/{repo}/issues/<map>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'` を使います。子 Issue 機能が使えない場合は、マップのタスクリストから子チケットを読み取り、担当者が設定されているもの、または `Blocked by` 行に未クローズの Issue があるものを除外します。
- **担当の取得**: `gh issue edit <n> --add-assignee @me` を実行します。これはセッション中の最初の書き込み操作です。
- **解決**: `gh issue comment <n> --body "<answer>"` で回答を投稿し、`gh issue close <n>` でクローズします。その後、マップの `## Decisions so far` 見出しの下に、判断内容を示す参照先（gist とリンク）を追加します。
