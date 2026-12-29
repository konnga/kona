# Git Workspace, History & PR

**English** · [简体中文](zh-CN/git-workspace.md)

Open **Workspace → Changes / History** or click the Git indicator in the session status bar. All Git reads and writes operate directly on the real repository, verifying `HEAD`, index, and file snapshots before mutating anything and coordinating cleanly with active Agents in the same worktree.

## Diff Review & Granular Staging

- **Comparison scopes**: Switch between **Unstaged**, **Staged**, **Session changes**, **Commit**, **Branch**, and **Latest turn** (when native patch records exist), with exact text `+ / −` counts and binary markers per file.
- **Inline review comments**: In **Unstaged**, **Staged**, and **Session changes**, click or drag across line numbers (`+`) to write line-level feedback and send it to the Agent via the composer draft; `⌘` / `Ctrl`-click any diff line to jump straight to that line in the editor.
- **File & line staging**:
  - Stage/unstage individual files or entire scopes, and **Revert all** (saves unstaged changes including untracked files to `git stash` before restoring).
  - For tracked UTF-8 text files, check added or deleted lines to stage or unstage them (`Space` to toggle, `Shift` for ranges, across multiple hunks, up to 2,000 lines at once).
- **Atomic commits**: Kona holds the native `index.lock`, applies changes onto a temporary index, and swaps it atomically; commits run existing repository hooks and signing configs without skipping checks.

## Three-Way Conflict Editor & Operation Control

- **Conflict resolution**: When unmerged paths exist, select **Conflicts** to inspect stages 2 & 3 with labels matched to the real operation (e.g. clearly distinguishing rebase target vs. replaying commit) and optional stage-1 common ancestor. Accept left, right, or both per conflict block or whole file, or edit directly.
- **Separated save & resolve**: **Save result** (`⌘S`) writes the working file while keeping the unmerged index entry; once no conflict markers remain, explicitly click **Mark resolved** to stage it.
- **Continue & abort**: Supports standard `merge`, `rebase` (merge backend), `cherry-pick`, and `revert` (including multi-commit sequences) at repository root. Every action requires a preview confirmation and automatically writes a pre-operation recovery backup to `git-recovery` (up to 128 MB) for manual recovery if needed. Complex interactive todos, submodules, and sparse checkouts remain in native Git.

## Branch History & Commit Comparison

- **Read-only browser**: Lists local/remote branches, worktree ownership, and locally cached ahead/behind counts (no implicit `fetch`). Paginates commits in topological order (50 per page, up to 10,000) with commit-message search, single-file path history, merge-parent selection, and fixed two-commit tree diffs.
- **Branch actions**:
  - **Create branch**: Creates a local ref from the selected commit without switching the working tree.
  - **Safe checkout**: Requires a clean index, clean working tree, and no unsaved drafts in the same worktree; recycles idle Agent processes while keeping native session IDs and task baselines.
  - **Safe delete**: Only deletes non-current local branches fully merged into the current branch (and local upstream if configured) via `git branch --delete`; never force-deletes.

## Remote Inspection & Single-Branch Push

- **Read-only remote view**: **History → Remotes** displays expanded fetch/push URLs (with credentials and query strings redacted) and local pending-push commits without contacting the network.
- **Single-branch push**: Click **Check push** to query the real remote ref (fetching only needed target objects without touching local tracking refs). Confirmation unlocks only for new branches or proven fast-forwards, protected by exact remote-tip preconditions with **no force-push path**. Authentication reuses local Git credential helpers and SSH agents.

## GitHub Pull Requests

- Available from Task details or **History → Remotes** for `github.com`, reusing your local `gh` CLI login (Kona stores only the binary path).
- **Create & link**: Requires the source branch to be pushed and matching the local commit; previews all parameters before sending a single REST request (draft by default) without auto-pushing or merging. Link new or existing PRs to tasks (up to 20 per task) and refresh status on demand.
- **Interrupt safety**: Persists a pending-verification record before submitting so network drops or crashes never trigger duplicate PR creation; users reconcile against GitHub before retrying.
