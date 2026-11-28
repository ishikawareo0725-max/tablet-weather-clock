# Claude Code 初心者ガイド

（2026年11月時点の公式ドキュメントに基づく）

## 1. 覚えておきたいスラッシュコマンド

| コマンド | 用途 |
|---|---|
| `/help` | コマンド一覧とヘルプ |
| `/init` | プロジェクトの`CLAUDE.md`を自動生成（規約・ビルド方法などをまとめてくれる） |
| `/memory` | `CLAUDE.md`の編集 |
| `/clear` | 会話を新規開始（プロジェクトの記憶=`CLAUDE.md`は消えない） |
| `/compact` | 長くなった会話を要約して圧縮 |
| `/context` | 今の文脈ウィンドウを何が占めているか確認 |
| `/model` | モデル切替 |
| `/config` | テーマやエディタモードなどの設定画面 |
| `/permissions` | 許可ルールの設定 |
| `/plan` | プランモードに入って計画から始める |
| `/diff` | 今の変更内容を確認 |
| `/review`（`/code-review`） | 差分の不具合チェック（`--fix`で修正も実行可） |
| `/security-review` | 差分のセキュリティ確認 |
| `/rewind` | コードと会話を以前の地点に戻す |
| `/loop` | 指定間隔で繰り返し実行（セッションを閉じると停止） |
| `/schedule` | クラウド上で定期実行タスクを組む |
| `/mcp` | MCPサーバーの接続状態確認 |
| `/doctor` | インストール・設定の診断 |

## 2. プランモード — 最初に覚えるべき最重要機能

`Shift+Tab`を押すと権限モードが切り替わり、`⏸ plan mode on`にすると**プランモード**に入ります。このモードでは読み取り・調査のみ行い、承認するまで実際の編集はされません。

**使いどき**: 不慣れなコードベースを触るとき、大きな変更を頼むとき。「まず計画を立てて」と頼めば、実行前に方針を確認できるので事故を防げます。初心者はまずこれを使う習慣をつけるのがおすすめです。

## 3. CLAUDE.md — Claudeが毎回読む「説明書」

コードから読み取れない情報（ビルド/テストコマンド、禁止事項、規約）を書いておくファイルです。

- `./CLAUDE.md`: チーム共有（gitで管理）
- `~/.claude/CLAUDE.md`: 自分専用、全プロジェクト共通
- `./CLAUDE.local.md`: 自分専用、このプロジェクト限定

`/init`で雛形を自動生成し、`/memory`で調整するのが簡単です。長すぎると守られにくくなるので200行程度に収めるのが推奨されています。

## 4. 権限モードの種類

| モード | 内容 |
|---|---|
| `default` | 編集・コマンド実行の前に毎回確認（**初心者はまずこれ**） |
| `acceptEdits` | ファイル編集は確認なしで進む |
| `plan` | 調査のみ、編集なし |
| `auto` | 危険度を自動判定して実行（新しいバージョンのデフォルト） |
| `bypassPermissions` | 確認なしで全実行。**隔離環境以外では使わない方が安全** |

`Shift+Tab`で`default`→`acceptEdits`→`plan`を切替できます。慣れないうちは`default`のまま、確認を見ながら進めるのが安心です。

## 5. 覚えると便利なショートカット

- `Esc Esc`: 入力を消去／巻き戻しメニュー表示
- `Ctrl+R`: コマンド履歴の検索
- `Ctrl+V`（Windowsは`Alt+V`）: 画像の貼り付け
- `Shift+Enter`: 入力欄で改行
- `?`: ショートカット一覧表示

## 6. 最初に試すとよい流れ

1. `/init`で`CLAUDE.md`を作る
2. プランモードで「このリポジトリの構成を調べて、〇〇を実装する計画を立てて」と頼む → 計画を確認してから承認
3. 実装後、`/diff`で変更内容を確認し、`/review`で不具合チェック
4. 会話が長くなったら`/compact`、別タスクに移るときは`/clear`
5. 失敗したら`Esc Esc`か`/rewind`で戻す

## 7. 初心者がよく誤解する点

- `/clear`で消えるのは**今の会話だけ**で、`CLAUDE.md`の内容は残る
- `auto`や`bypassPermissions`モードは「安全だから確認不要」という意味ではない。特に`bypassPermissions`は隔離環境専用
- `/loop`はセッションを閉じると止まる。常時実行したいなら`/schedule`（クラウド実行）を使う
- プランモード中でも設定次第で一部コマンドが実行されることがあるので、承認前に内容を読む習慣は必要

## 参考リンク

- コマンド: https://code.claude.com/docs/en/commands.md
- キーボードショートカット: https://code.claude.com/docs/en/interactive-mode.md
- 権限モード: https://code.claude.com/docs/en/permission-modes.md
- CLAUDE.md（メモリ）: https://code.claude.com/docs/en/memory.md
- MCP: https://code.claude.com/docs/en/mcp.md
- 定期実行 `/loop`: https://code.claude.com/docs/en/scheduled-tasks.md
