# Integration Readiness & Known Boundaries

**English** · [简体中文](zh-CN/readiness.md)

This page summarizes Kona's current Agent runtime coverage, platform boundaries, and verification entry points. Detailed design trade-offs live in [Agent Notes](../.agents/notes/README.md).

## Agent Integration Matrix

| Agent | Protocol / Integration | Current Status & Boundaries |
| --- | --- | --- |
| Claude Code | `stream-json` + read-only local JSONL history | Execution, approvals, resume, multi-account / custom API providers, native history, and OAuth quota reading implemented |
| Codex CLI | `app-server` (supports shared Unix socket) | Execution, approvals, async questions, private input, resume, native history, mid-turn takeover, and subscription quotas implemented; unsupported interactions (e.g. URL auth) auto-cancel |
| Pi | RPC + Kona approval extension + official SDK history | Execution, approvals, native history, custom API providers, and npm installer implemented; MCP/external extensions disabled by default; standalone binary history not supported |
| DeepSeek Harness | ACP + ephemeral read-only query plugin | Execution, approvals, resume, native history, custom API providers, and official balance reading implemented |
| Antigravity | ACP (`session/list` + `session/load`) | Execution, approvals, native history, cross-Agent handoff, and quota reading implemented |
| ZCode | `app-server` | Execution, approvals, resume, and native history implemented (verified against runtime 0.18.0) |
| WorkBuddy (CN / Intl) | `@tencent-ai/codebuddy-code` (`--acp`) + native dirs | Compatible runtime, browser login, multi-account isolation, approvals, and native history implemented; live commercial cloud verification awaits real user sign-in |
| 18+ ACP Ecosystem Agents | Generic ACP adapter | Covers Cursor, OpenCode, Gemini CLI, Kimi Code, Qwen Code, CodeBuddy, TRAE, Qoder, Kiro, GitHub Copilot, MiniMax Code, Goose, Kilo CLI, Cline, Oh My Pi, Hermes, Auggie, etc., backed by local CLIs |
| Doubao (Open Platform) | Open API (OAuth + PKCE + polling) | Developer app configuration and polling client implemented; live end-to-end testing awaits developer app qualification; SSE streaming and attachments not yet implemented |
| ChatGPT Personal Desktop | — | Not integrated; no verified bidirectional personal-chat control/history API exists, and Codex sessions are not substituted for it |

## Platform & Feature Boundaries

- **Operating systems**: Verified end-to-end on macOS (Apple Silicon) for desktop UI, PTY, Git, and packaging. Windows and Linux include build configs, PTY/shell adapters, and Linux backend regression suites; native desktop verification and signed/notarized release artifacts remain pending.
- **Git & workspace**: Single-branch push and GitHub PRs pass full local/protocol verification; live hosted-account checks require local `gh` / Git credentials. Force-push, batch push, LSP language servers, project-wide content search, and Agent-driven browser automation are not included.
- **Multi-Agent collaboration**: Supports single-level isolated worktree subtasks, parent collaboration bar, explicit handback, and sibling DAG queues. Automatic task splitting, nested delegations, auto-merge, and remote host execution are out of scope.

## Common Verification Commands

```sh
pnpm arch:check      # Layer boundaries, cross-repo isolation, and i18n checks
pnpm notes:check     # Agent Notes format, local links, and archive immutability
pnpm typecheck       # Vue renderer + Node/Electron main/service type checking
pnpm test            # Offline unit tests (no model quota consumed)
pnpm check           # Full offline verification (pty:prepare + typecheck + test + build)
pnpm verify --list   # List module-specific desktop and native runtime verification scripts
```
