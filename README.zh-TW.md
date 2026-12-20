<div align="center">

<img src="resources/icon.png" alt="Kona" width="92" />

# Kona

**讓你的所有本機 Coding Agents 在同一個沉靜工作台裡協同工作。**

<p>
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <b>繁體中文</b> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.ko.md">한국어</a> ·
  <a href="README.es.md">Español</a>
</p>

<p>
  <a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-macos-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-macos-light.svg" /><img src="docs/assets/download-macos-light.svg" alt="下載 macOS 版" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-windows-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-windows-light.svg" /><img src="docs/assets/download-windows-light.svg" alt="下載 Windows 版" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-linux-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-linux-light.svg" /><img src="docs/assets/download-linux-light.svg" alt="下載 Linux 版" height="38" /></picture></a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/kona-flow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/kona-flow-light.svg" />
  <img src="docs/assets/kona-flow-light.svg" alt="Kona 多 Agent 架構節點流向圖" width="100%" />
</picture>

</div>

---

## 特性

<table>
<tr>
<td width="34%" valign="middle">

### 多會話分割畫面並行

同一視窗最多並排展開 3 個即時 Agent 會話並自由調整比例，同步推進開發與審閱、直覺比對多 Agent 輸出。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/split-panes-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/split-panes-light.webp" />
  <img src="docs/assets/shots/split-panes-light.webp" alt="Kona 多會話分割畫面並行" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 多 Agent 協作與省流編排

支援「規劃 + 實作 + 唯讀審閱」等角色協作：透過異構模型分層路由、精簡上下文注入、並行合併回傳與靜默免喚醒主控有效節省 Token 與費用，完成後一鍵合併分支。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/collaboration-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/collaboration-light.webp" />
  <img src="docs/assets/shots/collaboration-light.webp" alt="Kona 多 Agent 協作與即時省流統計" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 三欄工作台與背景保活

單一視窗驅動 20+ 本機 Agent，支援就地切換模型與 `@` 檔案引用；獨立背景服務託管真實程序，關窗不中斷並支援跨 Agent 移交。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/workbench-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/workbench-light.webp" />
  <img src="docs/assets/shots/workbench-light.webp" alt="Kona 三欄桌面工作台" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 行級 Diff 批註與精準 Git

點選差異行或範圍即可行內批註並一鍵送回 Agent 修正，內建逐行暫存、狀態列切分支、三方衝突編輯與 GitHub PR。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/diff-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/diff-light.webp" />
  <img src="docs/assets/shots/diff-light.webp" alt="Kona 行級 Diff 批註與審查" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 工作總覽與 Worktree 編排

所有待審批與執行中任務集中呈現，一鍵 **允許 / 拒絕 / 停止**；支援獨立 Git worktree 並行子任務、角色範本與依賴佇列。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/overview-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/overview-light.webp" />
  <img src="docs/assets/shots/overview-light.webp" alt="Kona 工作總覽與並行 Worktree 審批" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 編輯器、PTY 終端與預覽

內建多語言程式碼編輯器與 `⌘⇧F` 全域搜尋，對話下方停靠關窗保活的真實 `node-pty` 終端，並以隔離瀏覽器直接預覽 `localhost`。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/terminal-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/terminal-light.webp" />
  <img src="docs/assets/shots/terminal-light.webp" alt="Kona 內建真實 PTY 終端與工作區" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 零侵入路由與 Skills / MCP

自訂供應商與 `cc-switch` 唯讀匯入按子程序隔離注入，不改本機全域設定；統一檢視並跨 Agent 同步 Skills 與 MCP。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/providers-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/providers-light.webp" />
  <img src="docs/assets/shots/providers-light.webp" alt="Kona 零侵入模型供應商路由畫布" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 統一用量與費用看板

自動彙整本機多來源 Agent 紀錄，呈現年度活躍熱力圖、每日 Token 趨勢、快取命中率與預估費用明細。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/usage-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/usage-light.webp" />
  <img src="docs/assets/shots/usage-light.webp" alt="Kona 多來源 Token 用量熱力圖與費用看板" width="100%" />
</picture>
</td>
</tr>
</table>

---

## 支援的 Agent

Kona 直接驅動你本機已安裝的真實 CLI 與執行環境——沿用原生帳號、讀取原生模型目錄並接續終端既有會話，不受專有格式綁定。

### 深度原生與專用執行環境整合

| Agent | 協定 | 原生歷史 / 恢復 | 自訂供應商 | 說明 |
| --- | --- | :---: | :---: | --- |
| **Claude Code** | `stream-json` | ✓ | ✓ | 原生模型目錄、寫入審批、會話恢復與隔離供應商路由 |
| **Codex CLI** | `app-server` | ✓ | ✓ | 真實模型執行、指令審批、權限控制、原生恢復與跨 Agent 移交 |
| **Pi 1.7+** | `rpc` | ✓ | ✓ | 真實程序執行環境、Kona 寫入審批擴充與自訂供應商 |
| **DeepSeek Harness (DSH)** | `acp` | ✓ | ✓ | ACP 執行環境、原生歷史留存與自訂模型路由 |
| **Antigravity** | `acp` | ✓ | — | 真實 ACP 執行、原生歷史讀取與跨 Agent 移交 |
| **WorkBuddy / WorkBuddy AI** | `acp` | ✓ | ✓ | 獨立多帳號設定與原生歷史整合 |
| **ZCode** | `app-server` | ✓ | — | 真實 runtime 驅動與原生會話歷史 |

### ACP 生態系（Agent Client Protocol）

Kona 同時開箱即用支援以下 18 個相容 ACP 協定的本機 Coding Agents：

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

> **進行中**：豆包（開放平台設定已就緒）與 ChatGPT 個人工作區整合的目前進度見 [接入狀態](docs/zh-CN/readiness.md) 與 [Agent 接入說明](docs/zh-CN/agent-setup.md)。

---

## 安裝

### 從 GitHub Releases 下載安裝檔

支援 **macOS**、**Windows** 與 **Linux** 的桌面安裝套件將透過 **[GitHub Releases](https://github.com/konnga/kona/releases/latest)** 發布：

| 平台 | 架構 | 套件格式 |
| --- | --- | --- |
| **macOS** | Apple Silicon (`arm64`) / Intel (`x64`) | `.dmg` / `.zip` |
| **Windows** | `x64` / `arm64` | `.exe`（安裝程式）/ `.zip` |
| **Linux** | `x64` / `arm64` | `.AppImage` / `.deb` |

1. 前往 [GitHub Releases](https://github.com/konnga/kona/releases/latest) 下載對應平台的最新版本。
2. 確認本機已安裝並登入至少一個支援的 Agent CLI（例如 `claude`、`codex`、`pi` 或任一 ACP CLI），或於 **設定 → 模型供應商** 中新增自訂服務。
3. 啟動 **Kona**，應用程式會自動偵測本機可用的 Agent 環境。

<details>
<summary><b>從原始碼建置與執行</b></summary>

需要 **Node.js >= 22.13** 與 **pnpm**。

```sh
pnpm install

# 啟動桌面開發環境（可使用 KONA_HOME 指定隔離資料目錄）
pnpm dev
```

常用驗證與打包指令：

```sh
pnpm test            # 離線單元測試（不消耗模型額度）
pnpm check           # 連結檢查、型別檢查、單元測試與完整建置
pnpm package         # 打包目前平台的桌面安裝產物
pnpm verify --list   # 列出各模組專項驗證腳本
```

</details>

---

## 開發者

感謝所有參與設計、建置與打磨 Kona 的貢獻者。

<a href="https://github.com/konnga/kona/graphs/contributors"><img src="https://contrib.rocks/image?repo=konnga/kona" alt="Kona 貢獻者清單" /></a>

---

## 開源授權

Kona 採用 **[GNU Affero General Public License v3.0](LICENSE)**（`AGPL-3.0-only`）開源授權：修改後散佈本軟體，或透過網路向使用者提供服務，均須以相同授權條款提供對應原始碼。

專案內隨附的第三方資料與移植程式碼保留各自授權，詳見 [`resources/licenses/`](resources/licenses) 與 [usage-adapters NOTICE](src/service/usage-adapters/NOTICE.md)。

---

<sub>
  <b>更多文件</b>：
  <a href="docs/zh-CN/agent-setup.md">Agent 接入</a> ·
  <a href="docs/zh-CN/agent-capabilities.md">Skills 與 MCP</a> ·
  <a href="docs/zh-CN/workspace.md">工作區</a> ·
  <a href="docs/zh-CN/git-workspace.md">Git 工作區</a> ·
  <a href="docs/zh-CN/work-overview.md">工作總覽</a> ·
  <a href="docs/zh-CN/usage-dashboard.md">用量看板</a> ·
  <a href="docs/zh-CN/settings.md">設定說明</a> ·
  <a href="docs/zh-CN/readiness.md">接入狀態</a> ·
  <a href=".agents/notes/README.md">架構決策</a>
</sub>
