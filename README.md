<div align="center">

<img src="resources/icon.png" alt="Kona" width="92" />

# Kona

**One calm, local-first desktop workbench for all your coding agents.**

<p>
  <b>English</b> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.zh-TW.md">繁體中文</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.ko.md">한국어</a> ·
  <a href="README.es.md">Español</a>
</p>

<p>
  <a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-macos-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-macos-light.svg" /><img src="docs/assets/download-macos-light.svg" alt="Download for macOS" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-windows-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-windows-light.svg" /><img src="docs/assets/download-windows-light.svg" alt="Download for Windows" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-linux-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-linux-light.svg" /><img src="docs/assets/download-linux-light.svg" alt="Download for Linux" height="38" /></picture></a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/kona-flow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/kona-flow-light.svg" />
  <img src="docs/assets/kona-flow-light.svg" alt="Kona multi-agent architecture flow diagram" width="100%" />
</picture>

</div>

---

## Features

<table>
<tr>
<td width="34%" valign="middle">

### Split-Pane Parallel Sessions

Open up to 3 live agent conversations side by side with resizable split panes—compare outputs, steer different agents simultaneously, and never lose context switching tabs.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/split-panes-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/split-panes-light.webp" />
  <img src="docs/assets/shots/split-panes-light.webp" alt="Kona split-pane parallel agent sessions" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Multi-Agent Collaboration & Token Savings

Pair flagship planners with cost-effective worktree implementers and read-only reviewers. Cross-model tiering, compact context injection, batched delivery, and silent completion measurably cut token spend—with one-click branch merge.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/collaboration-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/collaboration-light.webp" />
  <img src="docs/assets/shots/collaboration-light.webp" alt="Kona multi-agent collaboration and live token savings" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Calm Three-Column Workbench

Drive 20+ local agents in one window with inline model switching, `@` mentions, and an independent background daemon that keeps runs alive even after closing the window.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/workbench-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/workbench-light.webp" />
  <img src="docs/assets/shots/workbench-light.webp" alt="Kona three-column desktop workbench" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Inline Diff Review & Git

Click any diff line or range to leave review notes and send them straight back to the agent, with line-level staging, conflict resolution, and GitHub PRs built in.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/diff-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/diff-light.webp" />
  <img src="docs/assets/shots/diff-light.webp" alt="Kona inline diff review with line-level annotation" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Work Overview & Worktrees

Handle every pending approval in one feed with one-click **Allow / Reject / Stop**, and run parallel subtasks in isolated Git worktrees with role presets and queues.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/overview-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/overview-light.webp" />
  <img src="docs/assets/shots/overview-light.webp" alt="Kona work overview with pending approvals and parallel worktrees" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Editor, Real PTY & Preview

Edit code with multi-language highlighting and `⌘⇧F` search, dock a persistent `node-pty` terminal below chat, and preview `localhost` in an isolated browser.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/terminal-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/terminal-light.webp" />
  <img src="docs/assets/shots/terminal-light.webp" alt="Kona integrated real PTY terminal docked below conversation" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Zero-Drift Routing & Skills

Route custom providers (or read-only `cc-switch` imports) per child process without touching global CLI configs, and sync Skills & MCP across agents.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/providers-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/providers-light.webp" />
  <img src="docs/assets/shots/providers-light.webp" alt="Kona zero-drift model provider routing canvas" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Unified Usage & Spend

Aggregate local logs across every agent into one dashboard with an annual heatmap, daily token trends, cache hit rates, and estimated cost breakdowns.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/usage-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/usage-light.webp" />
  <img src="docs/assets/shots/usage-light.webp" alt="Kona unified token usage heatmap and spend analytics" width="100%" />
</picture>
</td>
</tr>
</table>

---

## Supported Agents

Kona drives the real CLIs and runtimes already installed on your machine—reusing your native accounts, reading native model catalogs, and resuming existing terminal sessions without proprietary lock-in.

### Native & Deep Runtime Integrations

| Agent | Transport | Native History & Resume | Custom Providers | Notes |
| --- | --- | :---: | :---: | --- |
| **Claude Code** | `stream-json` | ✓ | ✓ | Native model catalog, approvals, resume & isolated provider routing |
| **Codex CLI** | `app-server` | ✓ | ✓ | Live model execution, approvals, permissions, native resume & handoff |
| **Pi 1.7+** | `rpc` | ✓ | ✓ | Live runtime with Kona write-approval extension & custom providers |
| **DeepSeek Harness (DSH)** | `acp` | ✓ | ✓ | ACP runtime, native history retention & custom model routing |
| **Antigravity** | `acp` | ✓ | — | Live ACP execution, native history & cross-agent handoff |
| **WorkBuddy / WorkBuddy AI** | `acp` | ✓ | ✓ | Independent multi-account profiles & native history integration |
| **ZCode** | `app-server` | ✓ | — | Real runtime driver & native session history |

### ACP Ecosystem (Agent Client Protocol)

Kona also discovers and runs 18 ACP-compatible local coding agents out of the box:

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

> **In progress**: Doubao (open-platform configuration ready) and ChatGPT personal workspace integration are tracked in [Readiness & Verification](docs/readiness.md) and [Agent Setup](docs/agent-setup.md).

---

## Installation

### Download from GitHub Releases

Prebuilt desktop installers for **macOS**, **Windows**, and **Linux** are published via **[GitHub Releases](https://github.com/konnga/kona/releases/latest)**:

| Platform | Architecture | Package |
| --- | --- | --- |
| **macOS** | Apple Silicon (`arm64`) / Intel (`x64`) | `.dmg` / `.zip` |
| **Windows** | `x64` / `arm64` | `.exe` (Installer) / `.zip` |
| **Linux** | `x64` / `arm64` | `.AppImage` / `.deb` |

1. Download the latest package for your platform from [GitHub Releases](https://github.com/konnga/kona/releases/latest).
2. Make sure at least one supported local Agent CLI (such as `claude`, `codex`, `pi`, or an ACP CLI) is installed and signed in on your machine—or add a custom model provider in **Settings → Model provider**.
3. Launch **Kona**; it automatically discovers your installed local agents.

<details>
<summary><b>Build from source</b></summary>

Requires **Node.js >= 22.13** and **pnpm**.

```sh
pnpm install

# Start the desktop app in development mode (use KONA_HOME to isolate data)
pnpm dev
```

Useful verification and packaging scripts:

```sh
pnpm test            # Offline unit tests (no model quota consumed)
pnpm check           # Link checks, typecheck, unit tests, and full production build
pnpm package         # Build desktop installer artifacts for the current platform
pnpm verify --list   # List module-specific verification scripts
```

</details>

---

## Contributors

Thanks to everyone helping design, build, and refine Kona.

<a href="https://github.com/konnga/kona/graphs/contributors"><img src="https://contrib.rocks/image?repo=konnga/kona" alt="Kona contributors" /></a>

---

## License

Kona is licensed under the **[GNU Affero General Public License v3.0](LICENSE)** (`AGPL-3.0-only`). If you distribute modified versions or offer the software as a network service, you must make the corresponding source code available under the same license.

Bundled third-party data and adapted code retain their respective licenses; see [`resources/licenses/`](resources/licenses) and [usage-adapters NOTICE](src/service/usage-adapters/NOTICE.md).

---

<sub>
  <b>Docs</b>:
  <a href="docs/agent-setup.md">Agent Setup</a> ·
  <a href="docs/agent-capabilities.md">Skills &amp; MCP</a> ·
  <a href="docs/workspace.md">Workspace</a> ·
  <a href="docs/git-workspace.md">Git Workspace</a> ·
  <a href="docs/work-overview.md">Work Overview</a> ·
  <a href="docs/usage-dashboard.md">Usage Dashboard</a> ·
  <a href="docs/settings.md">Settings</a> ·
  <a href="docs/readiness.md">Readiness</a> ·
  <a href=".agents/notes/README.md">Architecture Notes</a>
</sub>
