<div align="center">

<img src="resources/icon.png" alt="Kona" width="92" />

# Kona

**上質なマルチエージェント操作体験のために。**

<p>
  <a href="https://github.com/konnga/kona/releases/latest"><img src="https://img.shields.io/github/v/release/konnga/kona?logo=github&amp;label=release&amp;color=1f6feb" alt="最新リリース" /></a>
  <a href="https://github.com/konnga/kona/releases"><img src="https://img.shields.io/github/downloads/konnga/kona/total?logo=github&amp;label=release%20downloads&amp;color=2ea043" alt="リリースダウンロード数" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/konnga/kona?color=d29922" alt="ライセンス" /></a>
  <a href="https://konnga.github.io/kona/en/"><img src="https://img.shields.io/badge/website-English-1f6feb" alt="公式サイト" /></a>
</p>

<p>
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <b>日本語</b> ·
  <a href="README.ko.md">한국어</a> ·
  <a href="README.es.md">Español</a>
</p>

<p>
  <a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-macos-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-macos-light.svg" /><img src="docs/assets/download-macos-light.svg" alt="macOS 版をダウンロード" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-windows-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-windows-light.svg" /><img src="docs/assets/download-windows-light.svg" alt="Windows 版をダウンロード" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-linux-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-linux-light.svg" /><img src="docs/assets/download-linux-light.svg" alt="Linux 版をダウンロード" height="38" /></picture></a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/kona-flow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/kona-flow-light.svg" />
  <img src="docs/assets/kona-flow-light.svg" alt="Kona マルチエージェント構成図" width="100%" />
</picture>

</div>

---

## 主な機能

<table>
<tr>
<td width="34%" valign="middle">

### 分割ペインによる並列セッション

最大 3 つのライブエージェント会話をドラッグ調整可能な分割ペインで並列表示。タブを切り替えずに実装とレビューを同時進行できます。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/split-panes-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/split-panes-light.webp" />
  <img src="docs/assets/shots/split-panes-light.webp" alt="Kona 分割ペイン並列セッション" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### マルチエージェント協調 & トークン節約

上位モデルの設計と高コスパモデルの Worktree 実装・読み取り専用レビューを連携。異種モデル階層化・コンパクト文脈注入・バッチ返却・サイレント完了でトークン消費を抑え、ワンクリックでマージできます。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/collaboration-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/collaboration-light.webp" />
  <img src="docs/assets/shots/collaboration-light.webp" alt="Kona マルチエージェント協調とトークン節約" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 3 カラムワークベンチ

20 以上のローカルエージェントをひとつの窓で操作。モデル切替・`@` 参照を備え、独立デーモンがウィンドウを閉じても実行を維持します。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/workbench-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/workbench-light.webp" />
  <img src="docs/assets/shots/workbench-light.webp" alt="Kona 3カラムデスクトップワークベンチ" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### インライン Diff レビュー & Git

Diff の行や範囲をクリックして注釈を残しそのままエージェントへ返送。行単位ステージング、3-way コンフリクト解決、GitHub PR も内蔵します。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/diff-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/diff-light.webp" />
  <img src="docs/assets/shots/diff-light.webp" alt="Kona インライン Diff レビューと行コメント" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### ワーク概要 & 独立 Worktree

すべての承認待ちを **Allow / Reject / Stop** で一括処理。独立 Git worktree での並列サブタスク実行、ロールプリセット、依存キューに対応します。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/overview-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/overview-light.webp" />
  <img src="docs/assets/shots/overview-light.webp" alt="Kona ワーク概要と並列 Worktree 承認" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### エディタ・PTY ターミナル・プレビュー

多言語コードエディタと `⌘⇧F` 横断検索を内蔵。ウィンドウを閉じても維持される `node-pty` ターミナルと分離 `localhost` プレビューを備えます。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/terminal-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/terminal-light.webp" />
  <img src="docs/assets/shots/terminal-light.webp" alt="Kona 内蔵 PTY ターミナルとコードワークスペース" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 非破壊ルーティング & Skills / MCP

グローバル CLI 設定を変えずにカスタムプロバイダーや `cc-switch` をプロセス単位で注入。Skills と MCP もエージェント横断で同期できます。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/providers-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/providers-light.webp" />
  <img src="docs/assets/shots/providers-light.webp" alt="Kona 非破壊モデルプロバイダールーティング" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 統合利用量 & コスト分析

ローカルの各エージェントログを自動集計し、年間ヒートマップ・日別トークン推移・キャッシュヒット率・推定コストを一覧表示します。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/usage-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/usage-light.webp" />
  <img src="docs/assets/shots/usage-light.webp" alt="Kona 統合トークン利用量ヒートマップとコスト分析" width="100%" />
</picture>
</td>
</tr>
</table>

---

## 対応エージェント

Kona はマシンにインストール済みの本物の CLI とランタイムを直接駆動します。ネイティブの認証とモデル一覧をそのまま活かし、ターミナルの既存セッションも途切れず引き継げます。

### ネイティブ & 専用ランタイム統合

| エージェント | プロトコル | ネイティブ履歴 / 再開 | カスタムプロバイダー | 概要 |
| --- | --- | :---: | :---: | --- |
| **Claude Code** | `stream-json` | ✓ | ✓ | ネイティブモデル一覧、承認制御、セッション再開、分離ルーティング |
| **Codex CLI** | `app-server` | ✓ | ✓ | 実モデル実行、コマンド承認、権限管理、ネイティブ再開、引き継ぎ |
| **Pi 1.7+** | `rpc` | ✓ | ✓ | 実プロセス実行、Kona 書き込み承認拡張、カスタムプロバイダー |
| **DeepSeek Harness (DSH)** | `acp` | ✓ | ✓ | ACP ランタイム、ネイティブ履歴保持、カスタムモデルルーティング |
| **Antigravity** | `acp` | ✓ | — | 実 ACP 実行、ネイティブ履歴読み込み、エージェント間引き継ぎ |
| **WorkBuddy / WorkBuddy AI** | `acp` | ✓ | ✓ | 独立マルチアカウントプロファイル、ネイティブ履歴連携 |
| **ZCode** | `app-server` | ✓ | — | 実ランタイムドライバー、ネイティブセッション履歴 |

### ACP エコシステム（Agent Client Protocol）

ACP 準拠のローカル Coding Agents 18 種類を自動検出してすぐに利用できます：

<p>
  <kbd>Cursor</kbd>&nbsp;
  <kbd>OpenCode</kbd>&nbsp;
  <kbd>Gemini CLI</kbd>&nbsp;
  <kbd>Kimi Code</kbd>&nbsp;
  <kbd>Qwen Code</kbd>&nbsp;
  <kbd>CodeBuddy</kbd>&nbsp;
  <kbd>TRAE</kbd>&nbsp;
  <kbd>Qoder</kbd>&nbsp;
  <kbd>Qoder CN</kbd>&nbsp;
  <kbd>Kiro</kbd>&nbsp;
  <kbd>GitHub Copilot</kbd>&nbsp;
  <kbd>MiniMax Code</kbd>&nbsp;
  <kbd>Goose</kbd>&nbsp;
  <kbd>Kilo CLI</kbd>&nbsp;
  <kbd>Cline</kbd>&nbsp;
  <kbd>Oh My Pi</kbd>&nbsp;
  <kbd>Hermes</kbd>&nbsp;
  <kbd>Auggie</kbd>
</p>

> **開発中**：Doubao（オープンプラットフォーム設定対応済み）および ChatGPT 個人ワークスペース統合の進捗は [Readiness & Verification](docs/readiness.md) と [Agent Setup](docs/agent-setup.md) をご覧ください。

---

## インストール

### GitHub Releases からダウンロード

**macOS**・**Windows**・**Linux** 向けのビルド済みデスクトップインストーラーは **[GitHub Releases](https://github.com/konnga/kona/releases/latest)** にて配布されます：

| プラットフォーム | アーキテクチャ | パッケージ形式 |
| --- | --- | --- |
| **macOS** | Apple Silicon (`arm64`) / Intel (`x64`) | `.dmg` / `.zip` |
| **Windows** | `x64` / `arm64` | `.exe`（インストーラー）/ `.zip` |
| **Linux** | `x64` / `arm64` | `.AppImage` / `.deb` |

1. [GitHub Releases](https://github.com/konnga/kona/releases/latest) からご利用の OS 向け最新パッケージをダウンロードします。
2. 対応するローカル Agent CLI（`claude`、`codex`、`pi`、または ACP 対応 CLI）が 1 つ以上インストール・ログイン済みであることを確認するか、**Settings → Model provider** からカスタムプロバイダーを追加します。
3. **Kona** を起動すると、利用可能なローカルエージェントが自動検出されます。

<details>
<summary><b>ソースからビルドして実行</b></summary>

**Node.js >= 22.13** と **pnpm** が必要です。

```sh
pnpm install

# 開発モードで起動（KONA_HOME でデータディレクトリを分離可能）
pnpm dev
```

主な検証・パッケージングコマンド：

```sh
pnpm test            # オフライン単体テスト（モデル消費なし）
pnpm check           # リンク検証・型チェック・単体テスト・本番ビルド
pnpm package         # 現在のプラットフォーム向けインストーラーを生成
pnpm verify --list   # モジュール別の検証スクリプト一覧を表示
```

</details>

---

## コントリビューター

Kona の設計・開発・改善に貢献してくださるすべての方々に感謝します。

[![Kona contributors](https://contrib.rocks/image?repo=konnga/kona&max=100)](https://github.com/konnga/kona/graphs/contributors)

---

## 次に読む

- [Agent Setup](docs/agent-setup.md) — ローカル CLI 検出・内蔵インストーラー・マルチアカウント・ゼロドリフトルーティング
- [Skills & MCP](docs/agent-capabilities.md) — エージェント横断での Skills / MCP の管理・同期・検索
- [Workspace](docs/workspace.md) — セッション分割・ネイティブ履歴・コードエディタ・PTY ターミナル・内蔵ブラウザ
- [Git Workspace](docs/git-workspace.md) — ハンク／行ステージング・インライン Diff 注釈・3-way コンフリクト・履歴・PR
- [Work Overview](docs/work-overview.md) — マルチエージェント総覧・Worktree サブタスク・DAG キュー・ロール
- [Usage Dashboard](docs/usage-dashboard.md) — 42 ソース対応のトークン分析・カスタム単価・クォータ表示
- [Settings](docs/settings.md) — テーマ外観・各種設定・キーボードショートカット
- [Readiness](docs/readiness.md) — エージェント対応状況・既知の制限・検証コマンド
- [Architecture Notes](.agents/notes/README.md) — 設計判断とトレードオフの記録

---

## ライセンス

Kona は **[GNU Affero General Public License v3.0](LICENSE)**（`AGPL-3.0-only`）のもとで公開されています。改変版の配布またはネットワークサービスとしての提供を行う場合は、同一ライセンスのもとで対応するソースコードを提供する必要があります。

同梱されたサードパーティデータおよび移植コードにはそれぞれのライセンスが適用されます。詳細は [`resources/licenses/`](resources/licenses) および [usage-adapters NOTICE](src/service/usage-adapters/NOTICE.md) を参照してください。
