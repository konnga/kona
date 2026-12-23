# Skills & MCP

**English** · [简体中文](zh-CN/agent-capabilities.md)

Click **Skills** or **MCP** at the right end of the bottom status bar to open the capability manager in the right-hand workspace pane. Filter by Agent or project on the left to browse Skills, Skill Packs, and MCP Servers, and inspect details, cross-source drift, and actions on the right.

## Source & Scope

Platform directory conventions, MCP config codecs (JSON / JSONC / TOML), and instruction scanning are pruned and vendored directly into Kona (`packages/service/src/skillbuddy/` and browser-safe `packages/shared/src/skillbuddy/`) with no external repository dependency.

- **Scan scope**: User view scans user-level roots; project and session views walk upward from the real `cwd` to the current Git worktree root (or `cwd` only for non-Git projects), honoring `CODEX_HOME`, `DSH_HOME`, and Kona's isolated account directories.
- **Interpreting results**: The panel displays on-disk configuration candidates; actual runtime loading depends on each Agent's launch boundary:

| Agent | Kona Launch & Loading Boundary |
| --- | --- |
| Codex | Native CLI starts in session `cwd`; supports explicit runtime verification of loaded Skills / MCP on an idle process |
| Claude Code | Native CLI starts in session `cwd`; panel lists on-disk candidates |
| Pi | Launched with `--no-mcp --no-extensions`; Skills apply natively while MCP is disabled |
| WorkBuddy / Antigravity / DSH | ACP starts with empty `mcpServers`; displays platform-level on-disk candidates |
| ZCode / Others | Displays local configuration candidates; runtime loading is governed by each binary |

## Management, Sync & Discovery

- **Skills**: Import a single `SKILL.md` or multi-skill directory, edit content inline, enable/disable or remove entries, and manage reusable Skill Packs (SkillBuddy v1 JSON import/export). Up to 128 files per skill and 8 MiB per import; bundled scripts are never executed.
- **MCP**: Add, edit (stdio / HTTP / SSE / WebSocket), toggle, or remove entries in writable user or project configs. Existing commands, URLs, and plaintext secrets are never echoed back into forms; cross-source transfers use environment variable references.
- **Distribute & sync**: Install or sync a skill/MCP entry to other scopes and Agents (preserving each target's enabled state), or use **Batch manage** to preview and apply changes together.
- **Discovery**: Search `skills.sh`, SkillHub, and GitHub repositories for Skills (with full file preview before import); search ModelScope / `mcp.so`, scan local npm / npx packages, or paste JSON / JSONC configs to import MCP servers.
- **Role references & runtime check**: Agent roles can declare required Skills / MCP names that are validated before task execution. For idle Codex sessions, **Runtime → Verify current process** inspects live Skills and MCP connection status without calling tools or sending model prompts.

## Safety & Recovery Boundaries

- **Read-only & redacted**: Scanning runs in an isolated, bounded worker (256 MiB heap, 20 s timeout; 512 KiB max skill, 2 MiB max MCP file, 1,000 items max) without connecting to external MCP servers, executing scripts, or following unsafe symlinks. Secret values and raw parse errors are never returned to the UI.
- **Preview & recovery snapshots**: Every write (including Codex `.codex/config.toml` single-field toggle) requires preview and explicit confirmation. Prior to writing, Kona saves an integrity-checked snapshot under `capability-recovery` / `mcp-recovery` (`0700`/`0600`, up to 100 snapshots) for verified rollback.
- **Concurrency protection**: Writes are blocked when an Agent, terminal, or unsaved editor draft is active in the same worktree; user-level writes protect all active sessions in the daemon.
