# Work Overview & Multi-Agent Collaboration

**English** · [简体中文](zh-CN/work-overview.md)

Kona brings everyday chats and formal deliverable tasks into one workbench and background daemon, supporting cross-project monitoring, explicit review receipts, isolated worktree delegations, and bounded dependency queues.

## Work Overview

The sidebar **Overview** aggregates live activity across all projects into **Needs Attention → Running → Queued → Recent**, with project, Agent, and keyword filters that persist when you jump into a session and return.

- **Live activity summaries**: Shows active tool/command execution, pending approvals, open questions, and failure summaries (kept in daemon memory only; private questions and raw tool output stay redacted).
- **Direct intervention**: Jump straight from an attention card to the exact approval, question, or diff annotation; **Stop** targets only the selected session.
- **Cross-Agent handoff**: After a stop or failure, explicitly hand off visible conversation context and working directory to another available Agent (provider-internal state is not transferred; accepted tasks require clicking **Continue editing** first).

## Tasks, Run Results & Manual Acceptance

The **Tasks** view offers list and board layouts. New tasks focus on the goal and acceptance criteria (title auto-fills from the first line if omitted) and can be saved as backlog or launched immediately.

- **Four statuses**: `Todo` → `In Progress` → `Pending Review` → `Accepted`. Finishing a run does not auto-accept a task; users inspect diffs, submit for review, and explicitly accept. Accepted tasks must be reopened via **Continue editing** before further runs.
- **Plan line feedback**: Attach line-level comments to any line of a task plan and insert them into the composer draft, with jump-back links from the draft to the referenced plan line.
- **Per-run results & snapshots**: **Workspace → Results** records observed file snapshots (exportable via native save dialog; common secret/env files are skipped), structured tool exit codes, and links to native replies. Submitting for review binds exact file versions and Git fingerprints that are re-verified on acceptance; acceptance never auto-commits, pushes, or merges.

## Subtask Delegation & Collaboration Bar

From a parent task's **Subtasks** section, delegate isolated Git worktree subtasks branched from the parent's current `HEAD` (single level, up to 16 subtasks per parent).

- **Isolated execution**: Each subtask gets its own worktree, session, Agent, and approval stream. Uncommitted changes in the parent directory are not copied, and creation neither launches the Agent nor grants tools.
- **Parent collaboration bar**: Displays each child's Agent, live status, pending approvals, and estimated token savings directly above the parent chat, with quick jump/return (preserving search and scroll position) and individual stop controls.
- **Review & handback**: Once a subtask is accepted, write a human-verified summary and **Send result back**; in the parent session, **Verify & add to draft** re-checks subtask files before appending the reference to your composer draft (no automatic code merge). Accepting the parent task requires all subtasks to be accepted and handed back with up-to-date results.

## Sibling Dependencies & Bounded Queue

Configure a sibling DAG and schedule a batch execution queue within a parent task (1–16 items per batch, concurrency limit 1–4, one active or paused batch globally):

- **Strict gating**: Downstream subtasks unlock only after upstream dependencies are manually accepted and handed back; modifying an upstream result invalidates downstream runs.
- **Controlled scheduling**: The daemon dispatches ready subtasks within the concurrency cap, supporting pause, resume, item cancellation, and targeted stop. Any failure, stop, or daemon restart automatically pauses remaining items without auto-replaying.

## Agent Roles & Task Templates

Save reusable local **Agent Roles** (name, instructions, default Agent/model, required Skills/MCP) and **Task Templates** (default goal, plan, role, and isolated worktree toggle) under **Tasks → Roles & Templates**.

- Tasks snapshot the exact role/template version at creation time so later edits or archiving never mutate existing or queued tasks.
- Role instructions are passed as regular task input and never bypass or elevate native Agent permissions (up to 100 roles and 100 templates; archived items can be restored).
