# Usage Dashboard & Status Bar Quotas

**English** · [简体中文](zh-CN/usage-dashboard.md)

Kona separates **historical token & spend analytics (Usage Dashboard)** from **live subscription quotas & account balances (bottom status bar)**, relying strictly on local records and official vendor endpoints without fabricating percentages or bills.

## Usage Dashboard

Open **Usage** in the sidebar to inspect total tokens, estimated cost, model requests, cache hit rate, an annual heatmap, daily/hourly stacked trends (split into uncached input, cache read, output, cache write, and unclassified), project model composition, multi-Agent collaboration token savings, and tool/model breakdowns.

- **Filters & comparisons**: Switch between Today, 7d, 30d, and 90d or click any heatmap day for hourly drill-down; filter by multiple tools, projects, and **Local usage vs. Kona sessions**, with equal-length period-over-period deltas.
- **Multi-currency display**: Keeps native USD estimates alongside local currency conversions (defaults to OS region; configurable in **Settings → General**) using dated Frankfurter reference rates with a 30-day offline cache.
- **Drill-down & custom pricing**: Click any chart segment or **Usage details** to inspect model/session/record rows and jump to linked sessions. Use **Adjust pricing** or **Settings → Usage & Pricing** to map model aliases or set custom USD/1M-token rates with live impact previews before recalculating history (vendor-reported costs always take precedence).

## Data Sources & Pricing Rules

Includes **42 registered local sources** (full list in [`packages/shared/src/usage-sources.ts`](../packages/shared/src/usage-sources.ts)):
- **Kona native readers (7)**: Codex, Claude Code, Pi, DeepSeek Harness, WorkBuddy (CN / Intl), ZCode, Antigravity.
- **IDEs, editors & CLIs (35)**: Cursor, Trae, GitHub Copilot, Gemini CLI, OpenCode, Kimi, Qwen Code, CodeBuddy, Kiro, Cline, Roo Code, Zed, Warp, Goose, Oh My Pi, Hermes, and more (adapted under MIT license; see [`NOTICE.md`](../packages/service/src/usage-adapters/NOTICE.md)).

- **Incremental & privacy-safe collection**: Runs in bounded worker processes with chunked resume for large (> 64 MB) JSONL logs. SQLite stores only timestamps, sources, models, projects, numeric counts, and file fingerprints—**never prompts, transcripts, API keys, or tool outputs**.
- **Price catalog**: Bundles 506 standard text price entries ([`packages/service/src/usage-prices.json`](../packages/service/src/usage-prices.json)) and periodically refreshes covered vendors from Models.dev without uploading local usage. Estimates are reference-only and do not reflect subscription plans or provider discounts.
- **Accounting rules**: Records missing cache breakdowns or reporting totals only go to **Unclassified**; text-estimated records are marked **Estimated** and excluded from real cache hit rate samples; native logs take priority over Kona turn summaries to prevent double counting.

## Bottom Agent Status Bar (Quotas & Balances)

Displays installed Agents, active status dots, and remaining quotas/balances. Click any item to view model groups, all windows, last-updated time, and reset times:

| Agent | Quota / Balance Source |
| --- | --- |
| Codex | `app-server` `account/rateLimits/read` (remaining % for ChatGPT plans; `API` for API profiles) |
| Claude Code | Native OAuth credentials → `/api/oauth/usage` (subscription accounts only; does not auto-refresh tokens) |
| Antigravity | Local `agy -p /usage --output-format json` (CLI ≥ 1.1.11; dedicated worker slot so slow queries do not block other Agents) |
| DeepSeek Harness | Read-only official account grant or official API key → `api.deepseek.com/user/balance` (shows granted & topped-up balance in native currency) |
| Other Agents | Shows running status and `Quota unavailable` |

- **Polling & backoff**: Polls every 15 min while focused, refreshes on window activation after 5 min, pauses when blurred or minimized, and supports manual refresh. Repeated failures back off from 30 s to 900 s (respecting `Retry-After`); expired windows clear cleanly rather than fabricating `100%`.
