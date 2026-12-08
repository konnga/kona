// Real Electron/preload/readers with explicit vendor protocol fixtures; no model calls.
import { _electron, expect } from "@playwright/test";
import { createRequire } from "node:module";
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  chmodSync,
  writeFileSync,
  readFileSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { Store } from "../src/service/store.ts";
import { createServer } from "vite";
const root = process.cwd(),
  require = createRequire(import.meta.url),
  home = realpathSync(mkdtempSync(join(tmpdir(), "kona-native-nav-"))),
  data = join(home, "data"),
  first = join(home, "minicode"),
  second = join(home, "ai-tank");
mkdirSync(first);
mkdirSync(second);
mkdirSync(".verification", { recursive: true });
const command = (name) => {
  const path = join(home, name);
  copyFileSync(join(root, `tests/fixtures/${name}.mjs`), path);
  chmodSync(path, 0o755);
  return path;
};
const codex = command("codex-history-agent"),
  dsh = command("dsh-history-agent");
const bad = join(home, "bad-history");
writeFileSync(
  bad,
  '#!/bin/sh\nif [ "$1" = "--version" ]; then echo bad-fixture; else exit 1; fi\n',
);
chmodSync(bad, 0o755);
const native = (id, cwd, title, active = false) => ({
  id,
  cwd,
  name: title,
  preview: "",
  createdAt: 100,
  updatedAt: 200,
  status: { type: active ? "active" : "notLoaded" },
});
for (const [project, title] of [
  [first, "Codex 项目原生会话"],
  [second, "第二项目 Codex 会话"],
])
  writeFileSync(
    join(project, ".native-history-fixture.json"),
    JSON.stringify({
      threads: [
        native("external", project, title),
        native("linked", project, "同一个已关联会话"),
        native("archived", project, "已归档原生会话"),
        native("busy", project, "原客户端运行中", true),
        native("outside", home, "不属于项目"),
      ],
      items: {
        external: [
          {
            turnId: "turn",
            item: {
              id: "reply",
              type: "agentMessage",
              text: "REAL_READER_FIXTURE_HISTORY",
            },
          },
        ],
      },
    }),
  );
const dshData = (project) => ({
  sessions: Array.from({ length: 34 }, (_, i) => ({
    header: { id: `dsh-${i}`, cwd: project, createdAt: i + 1 },
    title: `DSH 任务 ${String(i).padStart(2, "0")}`,
    persisted: true,
    live: false,
    sizeBytes: 1024,
  })),
  events: Object.fromEntries(
    Array.from({ length: 34 }, (_, i) => [
      `dsh-${i}`,
      [
        {
          seq: 0,
          time: i + 1,
          type: "user/message",
          data: {
            source: { kind: "user" },
            content: [{ type: "text", text: `第 ${i} 个任务` }],
          },
        },
      ],
    ]),
  ),
});
writeFileSync(
  join(first, ".dsh-history-fixture.json"),
  JSON.stringify(dshData(first)),
);
writeFileSync(
  join(second, ".dsh-history-fixture.json"),
  JSON.stringify({ sessions: [], events: {} }),
);
const store = new Store(data);
for (const id of [
  "claude",
  "codex",
  "dsh",
  "pi",
  "zcode",
  "antigravity",
  "workbuddy",
  "workbuddy-ai",
])
  store.setSetting(`agent.${id}.command`, join(home, "not-installed"));
store.setSetting("agent.codex.command", codex);
store.setSetting("agent.dsh.command", dsh);
store.setSetting("agent.antigravity.command", bad);
const p1 = store.addProject(first),
  p2 = store.addProject(second);
const linked = store.linkNative(p1.id, "codex", "linked", "本地标题保留"),
  archived = store.linkNative(p1.id, "codex", "archived", "已归档原生会话");
store.archive(archived.id, true);
store.close();
const env = { ...process.env, KONA_HOME: data, KONA_TEST_MODE: "1" };
delete env.ELECTRON_RUN_AS_NODE;
let app, page, pid, server;
const errors = [],
  report = {
    date: new Date().toISOString(),
    passed: false,
    evidence:
      "real Electron/backend/readers; synthetic Codex/DSH protocols, no cloud model",
    checks: [],
  };
const prefix =
  process.env.KONA_VERIFY_DEV === "1"
    ? "native-navigation-development"
    : "native-navigation";
const shot = async (name) => {
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.screenshot({
    path: `.verification/${prefix}-${name}.png`,
    animations: "disabled",
    scale: "css",
  });
};
const calls = (project) =>
  readFileSync(join(project, ".native-history-calls.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
const verifyLines = async (tree) => {
  const errors = await tree.evaluate((element) => {
    const ancestors = [];
    const errors = [];
    for (const row of element.querySelectorAll("[role=treeitem]")) {
      const level = Number(row.getAttribute("aria-level"));
      if (level === 1) {
        ancestors[0] = row;
        continue;
      }
      const line = row.querySelector(".au-tree-line-branch"),
        toggle = ancestors[level - 2]?.querySelector(".au-tree-toggle");
      if (!line || !toggle) {
        errors.push("missing parent connector");
        continue;
      }
      const a = line.getBoundingClientRect(),
        b = toggle.getBoundingClientRect();
      if (Math.abs(a.left - (b.left + b.width / 2)) > 1)
        errors.push("misaligned connector");
      if (
        row.getAttribute("aria-posinset") ===
          row.getAttribute("aria-setsize") &&
        row.querySelector("[data-branch-tail]")
      )
        errors.push("last child continues");
      ancestors[level - 1] = row;
    }
    return errors;
  });
  assert.deepEqual(errors, []);
};
try {
  if (process.env.KONA_VERIFY_DEV === "1") {
    server = await createServer({
      configFile: join(root, "vite.renderer.config.ts"),
      server: { host: "127.0.0.1", port: 0 },
    });
    await server.listen();
    env.ELECTRON_RENDERER_URL = `http://127.0.0.1:${server.httpServer.address().port}/`;
  }
  app = await _electron.launch({
    executablePath: require("electron"),
    args: [root],
    env,
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await expect
    .poll(
      () =>
        page
          .evaluate(async () => {
            try {
              return (await window.desktop.snapshot()).projects.length;
            } catch {
              return 0;
            }
          })
          .catch(() => 0),
      { timeout: 30000 },
    )
    .toBe(2);
  pid = JSON.parse(readFileSync(join(data, "service.json"), "utf8")).pid;
  const nav = page.locator(".navigation"),
    project = nav.locator(`[data-project-id="${p1.id}"]`),
    other = nav.locator(`[data-project-id="${p2.id}"]`);
  const tree = project.getByRole("tree", {
    name: "minicode 会话",
    exact: true,
  });
  const agentRows = (id) =>
    tree
      .getByRole("treeitem")
      .filter({ has: page.locator(`[data-agent-id="${id}"]`) });
  const cg = agentRows("codex"),
    dg = agentRows("dsh");
  const projectNode = tree.getByRole("treeitem", {
    name: "minicode",
    exact: true,
  });
  await expect(projectNode).toHaveAttribute("aria-level", "1");
  await expect(projectNode).toHaveAttribute("aria-expanded", "true");
  await expect(
    projectNode.locator(".navigation-project-label svg"),
  ).toBeVisible();
  assert.equal(
    await projectNode
      .locator(".navigation-project-label > span")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
    true,
    "project name stays fully visible beside its row actions",
  );
  await expect(
    projectNode.getByRole("button", {
      name: "刷新 minicode 的会话",
      exact: true,
    }),
  ).toBeEnabled();
  await expect(
    projectNode.getByRole("button", {
      name: "查看 minicode 的原生会话",
      exact: true,
    }),
  ).toBeEnabled();
  await expect(
    projectNode.getByRole("button", {
      name: "在 minicode 新建会话",
      exact: true,
    }),
  ).toBeEnabled();
  const projectFont = await projectNode
    .locator(".navigation-project-label")
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const agentFont = await tree
    .getByRole("treeitem", { name: "Codex", exact: true })
    .locator(".navigation-agent-label")
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  assert(
    projectFont > agentFont,
    "project name uses the larger root typography",
  );
  await expect(
    cg.getByRole("button", { name: "Codex 项目原生会话", exact: true }),
  ).toBeVisible();
  await expect(
    other.getByRole("button", { name: "第二项目 Codex 会话", exact: true }),
  ).toBeVisible();
  await expect(dg.locator(".session-link")).toHaveCount(30);
  await expect(
    project.getByRole("button", { name: "刷新 minicode 的会话", exact: true }),
  ).toBeEnabled();
  await expect(
    cg.getByRole("button", { name: "本地标题保留", exact: true }),
  ).toHaveCount(1);
  await expect(
    cg.getByRole("button", { name: "同一个已关联会话", exact: true }),
  ).toHaveCount(0);
  await expect(
    cg.getByRole("button", { name: "已归档原生会话", exact: true }),
  ).toHaveCount(0);
  await expect(
    cg.getByRole("button", { name: "原客户端运行中", exact: true }),
  ).toBeDisabled();
  await expect(
    nav.getByRole("button", { name: "不属于项目", exact: true }),
  ).toHaveCount(0);
  assert.equal(
    (await page.evaluate(() => window.desktop.snapshot())).sessions.length,
    2,
    "scanning does not import sessions",
  );
  for (const path of [first, second])
    assert(
      calls(path).every((call) =>
        ["initialize", "thread/list"].includes(call.method),
      ),
      "auto scan reads metadata only",
    );
  await expect(
    agentRows("antigravity").filter({ hasText: "未能读取原生会话" }),
  ).toBeVisible();
  const codexNode = tree.getByRole("treeitem", { name: "Codex", exact: true });
  await expect(project.locator(".session-tree")).toHaveAttribute(
    "data-lines",
    "true",
  );
  await verifyLines(tree);
  await expect(codexNode).toHaveAttribute("aria-level", "2");
  await expect(codexNode).toHaveAttribute("aria-expanded", "true");
  await codexNode.focus();
  await codexNode.press("ArrowLeft");
  await expect(codexNode).toHaveAttribute("aria-expanded", "false");
  await expect(cg.locator(".session-link")).toHaveCount(0);
  await codexNode.press("ArrowRight");
  await expect(codexNode).toHaveAttribute("aria-expanded", "true");
  await verifyLines(tree);
  await codexNode.press("ArrowRight");
  await expect(
    tree.getByRole("treeitem", { name: "本地标题保留", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(codexNode).toBeFocused();
  await codexNode.press("End");
  await expect(tree.getByRole("treeitem").last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(projectNode).toBeFocused();
  await nav.getByRole("button", { name: "搜索项目与会话", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "搜索会话", exact: true });
  await expect(search).toBeFocused();
  await search.fill("Codex 项目原生");
  await expect(cg.locator(".session-link")).toHaveCount(1);
  await search.fill("");
  await search.press("Escape");
  await tree
    .getByRole("treeitem", { name: "更多 DeepSeek Harness 会话", exact: true })
    .click();
  await expect(dg.locator(".session-link")).toHaveCount(34);
  await project
    .getByRole("button", { name: "刷新 minicode 的会话", exact: true })
    .click();
  await expect(
    project.getByRole("button", { name: "刷新 minicode 的会话", exact: true }),
  ).toBeEnabled();
  await expect(dg.locator(".session-link")).toHaveCount(34);
  await verifyLines(tree);
  await expect(
    tree.getByRole("treeitem", {
      name: "更多 DeepSeek Harness 会话",
      exact: true,
    }),
  ).toHaveCount(0);
  await cg
    .getByRole("button", { name: "Codex 项目原生会话", exact: true })
    .click();
  await expect(page.locator(".transcript")).toContainText(
    "REAL_READER_FIXTURE_HISTORY",
  );
  await expect(
    tree.getByRole("treeitem", { name: "Codex 项目原生会话", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await tree
    .getByRole("treeitem", { name: "Codex 项目原生会话", exact: true })
    .press("ArrowLeft");
  await expect(codexNode).toBeFocused();
  assert.equal(
    (await page.evaluate(() => window.desktop.snapshot())).sessions.length,
    3,
  );
  await expect(
    cg.getByRole("button", { name: "Codex 项目原生会话", exact: true }),
  ).toHaveCount(1);
  await cg
    .getByRole("button", { name: "Codex 项目原生会话", exact: true })
    .click();
  assert.equal(
    (await page.evaluate(() => window.desktop.snapshot())).sessions.length,
    3,
  );
  for (const path of [first, second])
    assert(
      !calls(path).some((call) =>
        ["thread/start", "thread/resume", "turn/start"].includes(call.method),
      ),
    );
  await nav.getByRole("button", { name: "归档", exact: true }).click();
  await expect(
    nav.getByRole("button", { name: "已归档原生会话", exact: true }),
  ).toBeVisible();
  await expect(
    nav.getByRole("button", { name: "Codex 项目原生会话", exact: true }),
  ).toHaveCount(0);
  await nav.getByRole("button", { name: "返回会话", exact: true }).click();
  const old = JSON.parse(
    readFileSync(join(first, ".native-history-fixture.json"), "utf8"),
  );
  old.threads.push(native("newly-created", first, "外部刚创建的会话"));
  writeFileSync(
    join(first, ".native-history-fixture.json"),
    JSON.stringify(old),
  );
  await project
    .getByRole("button", { name: "刷新 minicode 的会话", exact: true })
    .click();
  await expect(
    cg.getByRole("button", { name: "外部刚创建的会话", exact: true }),
  ).toBeVisible();
  await expect(
    project.getByRole("button", { name: "刷新 minicode 的会话", exact: true }),
  ).toBeEnabled();
  writeFileSync(join(first, ".native-history-fixture.json"), "{broken");
  await project
    .getByRole("button", { name: "刷新 minicode 的会话", exact: true })
    .click();
  await expect(cg.filter({ hasText: "未能读取原生会话" })).toBeVisible();
  await expect(
    cg.getByRole("button", { name: "外部刚创建的会话", exact: true }),
  ).toBeVisible();
  writeFileSync(
    join(first, ".native-history-fixture.json"),
    JSON.stringify(old),
  );
  await cg
    .getByRole("button", {
      name: "重试读取 minicode 的 Codex 会话",
      exact: true,
    })
    .click();
  await expect(cg.getByText("未能读取原生会话", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    project.getByRole("button", { name: "刷新 minicode 的会话", exact: true }),
  ).toBeEnabled();
  const createCodex = codexNode.getByRole("button", {
    name: "在 minicode 新建 Codex 会话",
    exact: true,
  });
  await createCodex.focus();
  await createCodex.press("ArrowLeft");
  await expect(createCodex).toBeFocused();
  await expect(codexNode).toHaveAttribute("aria-expanded", "true");
  const sessionCount = (await page.evaluate(() => window.desktop.snapshot()))
    .sessions.length;
  await createCodex.press("Enter");
  await expect(codexNode).toHaveAttribute("aria-expanded", "true");
  assert.equal(
    (await page.evaluate(() => window.desktop.snapshot())).sessions.length,
    sessionCount,
    "new conversation prepares a draft without creating an empty session",
  );
  await cg
    .getByRole("button", { name: "Codex 项目原生会话", exact: true })
    .click();
  await expect(
    tree.getByRole("treeitem", { name: "Codex 项目原生会话", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  const dshNode = tree.getByRole("treeitem", {
    name: "DeepSeek Harness",
    exact: true,
  });
  await dshNode.click();
  await expect(dshNode).toHaveAttribute("aria-expanded", "false");
  await expect(dg.locator(".session-link")).toHaveCount(0);
  await shot("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("dark");
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole("button", { name: "打开会话导航", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "会话", exact: true });
  await expect(
    sheet.getByRole("treeitem", { name: "DeepSeek Harness", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await verifyLines(
    sheet.getByRole("tree", { name: "minicode 会话", exact: true }),
  );
  await shot("narrow");
  assert.deepEqual(errors, []);
  report.passed = true;
  report.checks = [
    "project is the connected BTreeView root with folder icon and larger type",
    "project refresh/history/create actions stay on the root row",
    "Buddy BTreeView Agent/session levels and active selection",
    "tree connectors align to project and Agent toggles and end at final siblings",
    "tree arrows/Home/End navigate parents and children",
    "inline Agent creation keeps expansion without an empty session",
    "read-only metadata scan without importing or prompting",
    "project isolation, active native threads and duplicate reuse",
    "native pagination, search, refresh and failed refresh keeps list",
    "refresh preserves all 34 sessions across two loaded pages",
    "collapsed groups shared with mobile navigation",
    "desktop/dark/narrow",
  ];
  console.log(
    "PASS: grouped automatic native session discovery and click-to-open; protocol fixtures only.",
  );
} catch (error) {
  report.error = String(error);
  if (page) await shot("failure").catch(() => {});
  throw error;
} finally {
  writeFileSync(
    `.verification/${prefix}.json`,
    JSON.stringify(report, null, 2),
  );
  if (app) await app.close();
  if (server) await server.close();
  if (pid) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {}
  }
  rmSync(home, { recursive: true, force: true });
}
