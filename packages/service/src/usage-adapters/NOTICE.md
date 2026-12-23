# Format compatibility adapters

The `formats/` directory is a locally maintained MIT-licensed port of the passive
format readers from `juejin-cn/juejin-usage`, commit
`6bf7eaf6b489c2dec4dfabc479f59ac40bb08ca9`. Copyright (c) 2026 juejin-cn.
The license is distributed at `resources/licenses/juejin-usage.txt` and in the
packaged application. `manifest.json` records original paths and SHA-256 hashes.

This directory contains parsers and their format helpers only. Kona does not
install or invoke the juejin core package, cloud upload, hooks, gateway, or UI.
Kona owns process limits, scheduling, persistence, account isolation, numeric
validation, aggregation and renderer APIs. The existing native Kona parsers are
used for Codex, Claude, Pi, DSH, WorkBuddy, ZCode and Antigravity.

Format readers execute in a bounded worker. Each scan starts with fresh in-memory
cursors and replaces the source's numeric snapshot atomically. Raw parser cursor
state (which can contain incomplete text in some formats) is never persisted or
returned to the application. Only explicitly projected numeric buckets cross the
worker boundary. Failures retain the previous snapshot.

Upstream type-checking options differ; the frozen format files carry `ts-nocheck`.
The wrapper and numeric boundary are checked under Kona's strict TypeScript
configuration. Parser contract checks and test fixtures verify this compatibility
snapshot independently of live-source availability. Changes belong here and in
the boundary, not in the neighboring reference checkout.
