# Agent Setup, Accounts & Model Providers

**English** · [简体中文](zh-CN/agent-setup.md)

Kona manages local Agent CLI discovery, installation, authentication, model providers, and multi-account profiles in **Settings → Agent**. When starting a new session or task with an Agent that is not yet ready, you can complete installation or setup inline without losing your draft or task goal.

## Installation & Executable Path

- **Auto-discovery**: Click **Detect local Agents** to scan supported local binaries and read their versions. Standalone CLIs on `PATH` take precedence; when absent, Kona automatically falls back to desktop-app-bundled CLIs (Codex / ChatGPT Desktop, Claude Desktop, DeepSeek Harness, ZCode, WorkBuddy, OpenCode, and Goose).
- **Built-in installer**: Install Codex (`@openai/codex`), Claude Code (`@anthropic-ai/claude-code`), Pi (`@earendil-works/pi-coding-agent`), or WorkBuddy CLI (`@tencent-ai/codebuddy-code`) from the official npm registry into Kona's isolated directory. Kona displays the exact package name and version first, validates the binary with `--version` before enabling it, and never overwrites system installations.
- **Custom path**: Point any CLI-based Agent directly to an existing executable on disk.
- **Separated checks**: **Check connection** verifies the protocol handshake only; **Verify default model** sends an explicit user-triggered model request. Finding a binary is never reported as model availability.

## Model Providers (Zero-Drift Routing)

Add named API providers in **Settings → Agent → Accounts & Model Providers** or **Settings → Model Providers**. Credentials and endpoints are injected per child process via environment variables **without touching global CLI config files**. Selecting a default provider affects new sessions only; existing sessions stay bound to their original profile, and profiles referenced by existing sessions cannot be deleted.

| Agent | Wire Protocol | Notes |
| --- | --- | --- |
| Codex | OpenAI Responses | Enter the provider's model ID |
| Claude Code | Anthropic Messages | Enter a supported Claude model ID |
| Pi | OpenAI Chat Completions | Enter the provider's model ID (runs as `kona/<model>`) |
| DeepSeek Harness | Anthropic Messages | Select an exact model ID supported by the runtime |

- **Endpoint & secret safety**: Only `https://` or local loopback `http://` URLs are allowed (embedded credentials, query parameters, and fragments are rejected). API keys are encrypted via Electron `safeStorage`, decrypted only in background memory, and passed to child processes through environment variables. Keys are never stored in SQLite or returned to the renderer, and Kona refuses plaintext fallback when OS keychain storage is unavailable.

## Authentication & Multi-Account Profiles

- **Codex**: Reads native account status via `app-server` and launches browser ChatGPT sign-in; supports additional isolated login accounts with separate native home directories.
- **Claude Code**: Reads status via `claude auth status --json` and signs in via `claude auth login --claudeai`; supports isolated login accounts and multiple API provider profiles.
- **WorkBuddy (CN / International)**: Supports independent browser sign-in and multi-account isolation over the public `@tencent-ai/codebuddy-code` (`codebuddy --acp`) runtime, with encrypted credentials stored in `workbuddy-account.credentials` / `workbuddy-ai-account.credentials` and native sessions mapped to `~/.workbuddy` / `~/.workbuddy-ai` (overridable via env vars). A separate developer-owned Local Assistant open-platform configuration entry is retained for CN OAuth testing.
- **Doubao (Open Platform, in progress)**: Provides a developer-owned app configuration entry (App ID / App Secret, OAuth + S256 PKCE) and polling session client under **Settings → Agent → Doubao**; kept separate from local CLI sessions pending open-platform app qualification.
- **Other Agents**: Reuse their native login and configuration (including Antigravity, ZCode, and 18+ ACP ecosystem agents).

## Runtime Boundaries

- While login or account checks are active, new runs, path edits, and account switching for the same Agent are locked to prevent account mix-ups.
- After a background daemon restart, bound API keys are restored from the OS keychain before launching runs; if the keychain is unavailable, new runs fail cleanly while stop actions and read-only views remain usable.
- Native credentials and logs remain managed by each Agent; signing out inside Kona does not remotely revoke sessions with the vendor.
