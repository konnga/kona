# Sessions & Workspace

**English** · [简体中文](zh-CN/workspace.md)

Kona uses a three-column desktop workbench by default: **Project & Session Navigation** on the left, **Conversation & Split Panes** in the center, and the **Universal Workspace** on the right. The sidebar collapses to a 64 px icon rail and resizes freely; up to 3 live Agent sessions can run side by side in split panes. Narrow windows automatically switch to drawers and view toggles while preserving drafts and open tabs.

## Native Sessions & History Retention

- **Unified grouping & discovery**: The sidebar groups local and native sessions by **Project → Agent → Session** (with optional flat sorting and drag-and-drop ordering). Kona automatically scans native history for registered projects by canonical `cwd` without importing transcripts or making model requests.
- **Native retention by default (`native` mode)**: New sessions for Codex, Claude Code, Antigravity, Pi, ZCode, DeepSeek Harness, and WorkBuddy keep conversation transcripts exclusively in the Agent's native storage. Kona's SQLite stores only the native ID, project, title, run status, and uploaded attachment references; only the active turn lives in background memory. Legacy or explicitly local sessions remain supported.
- **Unified reading experience**:
  - Long conversations use dynamic-height virtual scrolling and on-demand paging; sessions with 4+ user messages display a clickable/draggable conversation timeline with local bookmarks on the left.
  - Completed tool calls and thinking steps fold into a **Turn steps** summary with explicit failure counts; toggle **View raw items** or search loaded messages (`⌘F` / `Ctrl+F`) at any time.
  - Code blocks include syntax highlighting and collapse when long; file links support `:line` and `#Lline` jumps into the editor. Local file references outside the workspace keep a file-type icon and path tooltip, and images among them preview on demand only after the backend re-reads the conversation record that links them (raster formats, up to 5 MB). Markdown renders strictly through whitelisted Vue nodes with no raw HTML execution or automatic remote image fetches.
- **External live follow & Codex mid-turn takeover**:
  - External Codex and Claude Code sessions follow native updates every 2 s (plus file-watch wakes) and Codex lazy-loads local screenshots; active Codex turns support asynchronous questions without blocking output.
  - External ZCode sessions watch their local session database (`cli/db/db.sqlite` and `-wal`) with 2 s change-triggered read spacing and a 10 s idle poll fallback, since each cold read starts an `app-server` process. Active state is derived from open assistant messages or running parts; work with no updates for 2 minutes is shown as unconfirmed.
  - Sessions running on a shared local Codex App Server (`codex app-server --listen unix://` or experimental `pnpm codex:shared`) offer **Take over active turn**, letting Kona handle live approvals, questions, stops, and follow-ups on the same native ID.

## Session Status Bar

Pinned above the composer for the active session:
- **Git**: Current branch, change breakdown (`M / A / D / R / ? / !`), and locally known ahead/behind counts; click to open Changes.
- **Context & Cumulative Tokens**: Native runtime metrics (input includes cache; tooltip breaks down categories without double counting; missing fields show `Not provided` rather than estimates).
- **Execution Time & Per-Turn Usage**: Tracks cumulative active run time initiated in Kona (excluding idle gaps). Each turn footer shows token usage, finish time, and duration.
- **Generation speed** (⚡ tok/s) updates every second while Codex, Claude, Pi or a DSH version with native stream events is generating. The current call's estimate is marked “≈” and uses about four ASCII characters or one other character per token. Actual model tokenization and billed usage may differ. Settlement, tools and approvals clear this transient reading and restore the session average. Estimates remain in memory and never enter usage totals. Session and turn averages divide native output tokens by generation time across measurable calls, excluding the wait for the first token, tools and approvals. Each reply shows its turn average. Codex counts measurable non-reasoning output only. When only turn totals are available, “Turn avg.” includes the full turn duration, including waits and tools.

## File Workspace & Code Editor

The right-hand workspace hosts up to 24 universal tabs per session. Click `+` to search project files or open Terminal, Files, Changes, Browser, History, Results, or Tasks.

- **File tree & search**: On-demand directory tree (excluding `.git`) with keyboard navigation, `? query` project-wide filename search, local image preview (PNG / JPEG / GIF / WebP up to 5 MB), and Markdown preview.
- **Code editor**: Powered by CodeMirror with syntax highlighting, line numbers, folding, undo/redo, in-file find/replace, and line-range quoting into the composer draft (up to 200 lines / 12,000 chars).
- **Atomic save & conflict protection**: Supports UTF-8 text files up to 1 MB with in-memory drafts. Silent auto-save is enabled by default (saving 1s after typing stops and on tab switch or focus loss, toggleable from the editor `…` menu or Settings, alongside immediate `⌘S` / `Ctrl+S` saving). Every save verifies file hash and identity before atomic temp-file replacement; external modifications preserve your draft for manual side-by-side merging instead of overwriting. Saving pauses while an Agent is active in the same worktree.

## Built-in Terminal

Real `node-pty` + `xterm.js` shells (up to 3 per workspace, 8 app-wide) in workspace tabs or the bottom dock, with split panes (`⌘D`), history search (`⌘F`), clear (`⌘K`), OSC 7 live working-directory sync, and clickable file/URL links.

Use the arrow beside a terminal tab in the bottom dock to switch to an open terminal, open an active Git worktree, or choose a project marked with **+** to open a terminal in its root directory. Worktree terminal tabs automatically display the session title or semantic branch name instead of raw worktree hash directories. Your conversation stays in place and background processes keep running.

- **Daemon persistence**: Background PTYs survive tab switches, pane collapse, and window closes with a 1,000-line screen buffer; output stays in daemon memory and is never written to SQLite.
- **Non-blocking & independent**: Runs as a manual local shell alongside active Agents, file edits, and Git writes (checked only before deleting a Git worktree), outside Agent tool approvals.
- **Platform support**: Verified end-to-end on macOS arm64; Linux (Bash/Zsh) and Windows (Git Bash → PowerShell → `cmd.exe`) adapters are implemented and pending native desktop verification.

## Port Manager & Worktree Quick Launch

The **Ports** popover in the bottom-right status bar tracks active local TCP ports and launches dev servers across Git worktrees:

- **Port attribution & controls**: Displays ports spawned inside Kona terminals or matching registered project and worktree directories by default (with a toggle for all local user listening ports). Copy `http://localhost:<port>`, preview in the built-in browser or system browser, jump to the owning terminal tab, or stop the foreground server process group while keeping the interactive shell alive. With the Cloudflare plugin, expand the Vite entry to see its callback, worker and inspector ports. A Node.js inspector with a single service entry is grouped the same way. The status count, launch badges and takeover menu include only top-level ports.
- **Worktree quick launch & conflict takeover**: Automatically detects `package.json` scripts (`pnpm`, `yarn`, `bun`, `npm`) alongside per-project custom launch commands. Launch directly into an idle or new built-in terminal for any worktree, take over ports occupied by sibling worktrees in one click, or select **Auto-assign port** to run multiple previews. Kona passes a free port through the `PORT` environment variable. The launch script must read this variable to use the assigned port.

## Built-in Browser

Isolated Electron `WebContentsView` tabs (up to 12 shared across the window) supporting `http://`, `https://`, `localhost` dev servers, and explicit local `file://` pages. Markdown and terminal URLs open here by default, with one-click **Quote page link** into your draft.

- **Security isolation**: Uses a dedicated browser partition (separate from system browser sessions), exposes no local file/terminal/Agent APIs, blocks remote-to-`file://` navigation, and disables automatic downloads and camera/mic/location permissions. Manual browsing only; Agents cannot drive the browser.
