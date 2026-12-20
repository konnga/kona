# Settings & Keyboard Shortcuts

**English** · [简体中文](zh-CN/settings.md)

Click the gear icon at the bottom of the sidebar to open Settings. Press `/` to search categories, use arrow keys to navigate, and press `Esc` to clear search or return to the workbench (preserving drafts, open files, and workspace tabs).

## Settings Categories

| Category | Options |
| --- | --- |
| General | UI language (Follow system / English / 简体中文 / 繁體中文 / 日本語 / 한국어), send-message shortcut, default expand thinking/tools, background completion & approval notifications, display currency, default history retention & isolated worktree for new sessions |
| Appearance | Light / Dark / System mode, built-in & custom themes, live miniature workbench preview, WCAG 4.5:1 contrast check & one-click fix, inline HEX/RGB editing, custom local fonts & code ligatures, density/font size, single-theme (v1) & light/dark pair (v2) JSON import/export |
| Workspace | Sidebar & workspace layout, default workspace tab, conversation column width, reset layout, word wrap, editor line numbers, default diff view |
| Shortcuts | Full platform-aware keyboard shortcut reference |
| Agent | Local binary detection, versions, built-in installer or custom path, connection/model checks, multi-account & API providers, open-platform entries |
| Projects | Manage registered project folders and browse native sessions per project |
| Usage & Pricing | Manage model aliases and custom token pricing with 365-day impact previews |
| About | App version, background daemon status, and reconnect action |

- **Sidebar ordering & width**: Project/Agent drag-and-drop ordering is shared across the sidebar, bottom status bar, and Agent settings. The desktop sidebar resizes via drag or keyboard arrows (default 232 px, max 420 px; double-click divider to reset).
- **Local persistence**: Language saves to `locale-preference.json`; currency and cached rates save to `currency-preference.json` / `currency-rates.json`. New-session defaults never alter existing sessions.

## Key Shortcuts

On Windows and Linux, replace `⌘` with `Ctrl`.

| Shortcut | Action |
| --- | --- |
| `⌘N` / `⇧⌘N` | New session / New task dialog |
| `⌘K` | Focus project & session search |
| `⇧⌘P` | Open command palette |
| `⇧⌘L` | Toggle light / dark appearance |
| `⌘/` | Open keyboard shortcuts settings |
| `⌘F` | Search loaded messages, or find inside the editor / terminal |
| `⌘P` / `⌘T` / `⌘W` | Focus workspace file search / New workspace tab / Close active tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Cycle workspace tabs |
| `` Ctrl+` `` | Toggle built-in terminal |
| `⌘D` (in terminal) | Split terminal side by side |
| `⌘S` | Save current editor file or conflict merge result |
