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
  utimesSync,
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
const account = join(home, 'codex-home');
mkdirSync(join(account, 'sessions'), { recursive: true });
const env = { ...process.env, KONA_HOME: data, CODEX_HOME: account, KONA_TEST_MODE: "1" };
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
async function beginSort(sourceItem, targetItem, horizontal = false) {
  await expect(sourceItem).toBeInViewport({ ratio: 1 });
  await expect(targetItem).toBeInViewport({ ratio: 1 });
  const source = await sourceItem.boundingBox();
  const target = await targetItem.boundingBox();
  assert(source && target);
  const from = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
  const to = {
    x: target.x + (horizontal ? 4 : target.width / 2),
    y: target.y + (horizontal ? target.height / 2 : 3),
  };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y);
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await expect(page.locator(".sort-preview")).toBeVisible();
  await expect(page.locator(".sort-insertion")).toBeVisible();
}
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
  const nav = page.locator(".navigation");
  const tree = nav.getByRole("tree", { name: "项目与会话", exact: true });
  const treeViewport = root => root.locator('.session-tree[data-virtual] .au-tree-scroll > .au-scroll-area-viewport');
  const sessionViewport = treeViewport(nav);
  const scrollTree = end => sessionViewport.evaluate((el, end) => { el.scrollTop = end ? el.scrollHeight : 0 }, end);
  async function readVirtualRows(viewport = sessionViewport, selector = '.session-link, .navigation-more') {
    return viewport.evaluate(async (el, selector) => {
      const rows = new Map();
      if (!el.clientHeight) throw new Error('Session viewport has no height');
      const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      for (let top = 0; ; top += el.clientHeight) {
        el.scrollTop = top;
        await frame();
        const mounted = el.querySelectorAll('[data-tree-index]');
        const height = mounted[0].getBoundingClientRect().height;
        if (mounted.length > Math.ceil(el.clientHeight / height) + 8) throw new Error('Tree exceeded the virtual window');
        for (const item of mounted) {
          const label = item.querySelector(selector);
          if (!label) continue;
          rows.set(Number(item.dataset.treeIndex), {
            project: label.dataset.projectId, agent: label.dataset.agentId,
            id: label.dataset.nativeId ?? label.dataset.sessionId, more: label.classList.contains('navigation-more'),
          });
        }
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) break;
      }
      el.scrollTop = 0;
      await frame();
      return [...rows.values()];
    }, selector);
  }
  const projectNode = tree.getByRole("treeitem", { name: "minicode", exact: true });
  const otherNode = tree.getByRole("treeitem", { name: "ai-tank", exact: true });
  const folderLabels = tree.locator(".navigation-project-label[data-project-id]");
  const rows = (projectId) => tree.locator('.session-link[data-project-id="' + projectId + '"]');
  const primaryRows = rows(p1.id);
  const olderChat = primaryRows.and(tree.locator('[data-native-id="dsh-0"]'));
  const more = tree.locator('.navigation-more[data-project-id="' + p1.id + '"]');
  const chat = (title) => primaryRows.and(tree.getByRole("button", { name: title, exact: true }));
  const projectMenu = () => projectNode.getByRole("button", { name: "minicode 选项", exact: true }).click();
  const agents = (root) => root.locator('.navigation-agent-label[data-project-id="' + p1.id + '"]');
  const agentIds = (root) => agents(root).evaluateAll(items => items.map(item => item.dataset.agentId));
  const dshGroup = tree.getByRole("treeitem", { name: "DeepSeek Harness", exact: true }).filter({
    has: page.locator('.navigation-agent-label[data-project-id="' + p1.id + '"][data-agent-id="dsh"]'),
  });
  const dshSessions = primaryRows.and(tree.locator('[data-agent-id="dsh"]'));
  async function setGrouping(root, name) {
    await root.getByRole("button", { name: "会话排序", exact: true }).click();
    await page.getByRole("menuitemcheckbox", { name, exact: true }).click();
  }

  await expect(dshSessions.first()).toBeAttached();
  await expect.poll(async () => {
    await scrollTree(true);
    return otherNode.evaluateAll(rows => rows[0]?.getAttribute('aria-expanded'));
  }).toBe('true');
  await otherNode.click();
  await scrollTree(false);
  await expect(dshGroup).toHaveAttribute("aria-level", "2");
  await expect(dshSessions).toHaveCount(5);
  await expect(chat("本地标题保留")).toBeVisible();
  const preview = page.locator('.session-summary');
  const context = page.locator('.session-context-menu');
  const linkedRow = chat('本地标题保留');
  const externalRow = chat('Codex 项目原生会话');
  await externalRow.hover();
  await expect(preview).toContainText('Codex 项目原生会话');
  await expect(preview).toContainText('minicode');
  await expect(preview).toHaveAttribute('data-side', 'right');
  await shot('session-hover');
  const rowBox = await externalRow.boundingBox();
  await externalRow.click({ button: 'right' });
  await expect(preview).toBeHidden();
  await expect(context).toBeVisible();
  await expect(context.getByRole('menuitem', { name: '在分屏中打开' })).toBeEnabled();
  const menuBox = await context.boundingBox();
  assert(rowBox && menuBox && Math.abs(menuBox.y - (rowBox.y + rowBox.height / 2)) < 12);
  assert(Math.abs(menuBox.x - (rowBox.x + rowBox.width / 2)) < 12);
  await context.getByRole('menuitem', { name: '复制' }).hover();
  await expect(page.getByRole('menuitem', { name: '工作目录' })).toBeVisible();
  await shot('session-menu');
  await page.keyboard.press('Escape');
  await expect(context).toBeHidden();
  const titleField = root => root.getByRole('textbox', { name: '会话名称', exact: true });
  await externalRow.click({ button: 'right' });
  await expect(context).toBeVisible();
  await page.keyboard.press('r');
  await expect(titleField(tree)).toBeFocused();
  assert.equal(await titleField(tree).evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), 'Codex 项目原生会话');
  await shot('rename-row');
  await titleField(tree).fill('取消未关联会话改名');
  await titleField(tree).press('Escape');
  await expect(externalRow).toBeVisible();
  assert.equal((await page.evaluate(() => window.desktop.snapshot())).sessions.length, 2);
  await linkedRow.click({ button: 'right' });
  await context.getByRole('menuitem', { name: '标记为未读' }).click();
  await expect(linkedRow.locator('[data-completed]')).toBeVisible();
  await expect(nav.locator('.agent-dock-group[data-group="completed"]')).toHaveCount(0);
  await tree.getByRole('treeitem', { name: '本地标题保留', exact: true }).press('Shift+F10');
  await expect(context.getByRole('menuitem', { name: '标记为已读' })).toBeVisible();
  await page.keyboard.press('u');
  await expect(linkedRow.locator('[data-completed]')).toHaveCount(0);
  await expect(tree.locator('[aria-selected="true"]')).toHaveCount(0);
  await nav.locator('.agent-dock-disclosure[aria-expanded="true"]').click();
  await expect(dshGroup.getByRole("button", { name: "在 minicode 新建 DeepSeek Harness 会话", exact: true })).toBeVisible();
  for (const item of await dshSessions.evaluateAll(items => items.map(row => row.closest("[role=treeitem]")?.getAttribute("aria-level")))) assert.equal(item, "3");
  await dshGroup.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(dshGroup).toHaveAttribute("aria-expanded", "false");
  await expect(dshSessions).toHaveCount(0);
  await expect(chat("本地标题保留")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(dshSessions).toHaveCount(5);
  await more.and(tree.locator('[data-agent-id="dsh"]')).click();
  await expect.poll(async () => (await readVirtualRows()).filter(row => row.project === p1.id && row.agent === 'dsh' && !row.more).length).toBe(15);
  await expect(chat("本地标题保留")).toBeVisible();
  await dshGroup.locator(".navigation-agent-label").click();
  await dshGroup.locator(".navigation-agent-label").click();
  await expect(dshSessions).toHaveCount(5);
  await expect(agents(tree)).toHaveCount(3);
  const originalGroups = await agentIds(tree);
  const reorderedGroups = [originalGroups.at(-1), ...originalGroups.slice(0, -1)];
  await beginSort(agents(tree).last(), agents(tree).first());
  await expect.poll(() => tree.locator("[data-tree-sort-source]").count()).toBeGreaterThan(1);
  await page.mouse.up();
  await expect.poll(() => agentIds(tree)).toEqual(reorderedGroups);
  await expect.poll(async () => (await page.locator(".agent-status-item[data-agent]").evaluateAll(items => items.map(item => item.dataset.agent)))
    .filter(id => reorderedGroups.includes(id))).toEqual(reorderedGroups);
  await verifyLines(tree);
  await shot("grouped-light");
  await page.emulateMedia({ colorScheme: "dark" });
  await linkedRow.hover();
  await expect(preview).toHaveAttribute('data-theme', 'dark');
  await shot('session-hover-dark');
  await page.mouse.move(500, 500);
  await shot("grouped-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await otherNode.click();
  await setGrouping(nav, "按项目混排");
  await expect(agents(tree)).toHaveCount(0);

  await expect(projectNode).toHaveAttribute("aria-level", "1");
  await expect(projectNode).toHaveAttribute("aria-expanded", "true");
  await expect(otherNode).toHaveAttribute("aria-expanded", "true");
  await expect(projectNode.locator(".navigation-project-label svg")).toBeVisible();
  await expect(projectNode.getByRole("button", { name: "在 minicode 新建会话", exact: true })).toBeEnabled();
  await expect(tree.getByRole("treeitem", { name: "未能读取 Antigravity 会话", exact: true }).first()).toBeVisible();
  await expect(primaryRows).toHaveCount(5);
  await expect(chat("本地标题保留")).toHaveCount(1);
  await expect(chat("同一个已关联会话")).toHaveCount(0);
  await expect(chat("已归档原生会话")).toHaveCount(0);
  await expect(nav.getByRole("button", { name: "不属于项目", exact: true })).toHaveCount(0);
  await scrollTree(true);
  await expect(rows(p2.id).and(tree.getByRole("button", { name: "第二项目 Codex 会话", exact: true }))).toBeVisible();
  await scrollTree(false);
  await expect(projectNode).toBeAttached();
  assert.equal((await page.evaluate(() => window.desktop.snapshot())).sessions.length, 2);
  await verifyLines(tree);

  const projectRows = async () => (await readVirtualRows()).filter(row => row.project === p1.id);
  for (const count of [15, 25, 35, 37]) {
    await scrollTree(true);
    await more.click();
    await expect.poll(async () => (await projectRows()).filter(row => !row.more).length).toBe(count);
  }
  const allRows = await projectRows();
  assert.equal(new Set(allRows.filter(row => row.agent === 'dsh').map(row => row.id)).size, 34);
  assert(!allRows.some(row => row.more));
  assert(await primaryRows.count() < allRows.length);
  await projectNode.focus();
  await page.keyboard.press('End');
  await expect(tree.locator('[role=treeitem]:focus')).toBeInViewport();
  await expect(projectNode).toHaveCount(0);
  await page.keyboard.press('Home');
  await expect(projectNode).toBeFocused();
  await expect(chat("原客户端运行中")).toBeEnabled();
  const codexIndex = allRows.findIndex(row => row.id === 'external');
  const dshIndex = allRows.findIndex(row => row.id === 'dsh-33');
  assert(codexIndex >= 0 && dshIndex >= 0 && codexIndex < dshIndex, "different Agents share one activity order");

  await scrollTree(false);
  await externalRow.hover();
  await expect(preview).toBeVisible();
  // Scroll less than a row so the pointer stays over the same session.
  await sessionViewport.evaluate(el => el.scrollBy({ top: 6, behavior: 'instant' }));
  await expect(preview).toBeHidden();

  await chat("Codex 项目原生会话").click();
  await expect(page.locator(".transcript:not(.transcript-current-work)")).toContainText("REAL_READER_FIXTURE_HISTORY");
  const selected = tree.getByRole("treeitem", { name: "Codex 项目原生会话", exact: true });
  await expect(selected).toHaveAttribute("aria-selected", "true");
  await page.getByRole('button', { name: '会话操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '重命名', exact: true }).click();
  const headerField = titleField(page.locator('.conversation-heading'));
  await expect(headerField).toBeFocused();
  await shot('rename-header');
  await headerField.fill('   ');
  await headerField.press('Enter');
  await expect(page.locator('.conversation-heading h1')).toHaveText('Codex 项目原生会话');
  await selected.focus();
  await selected.press("ArrowLeft");
  await expect(projectNode).toBeFocused();
  await projectNode.press("ArrowLeft");
  await expect(projectNode).toHaveAttribute("aria-expanded", "false");
  await expect(otherNode).toHaveAttribute("aria-expanded", "true");
  await expect(primaryRows).toHaveCount(0);
  await expect(page.locator(".transcript:not(.transcript-current-work)")).toContainText("REAL_READER_FIXTURE_HISTORY");
  await projectNode.press("ArrowRight");
  await expect(primaryRows).toHaveCount(5);

  const searchToggle = nav.getByRole("button", { name: "搜索项目与会话", exact: true });
  async function searchFor(query) {
    await searchToggle.click();
    const field = page.getByRole("searchbox", { name: "搜索会话", exact: true });
    await expect(field).toBeFocused();
    await field.fill(query);
    await field.press("Enter");
  }
  await projectNode.click();
  await searchFor("DSH 任务 00");
  await expect(chat("DSH 任务 00")).toBeVisible();
  await chat("DSH 任务 00").click();
  await searchFor("");
  await expect(projectNode).toHaveAttribute("aria-expanded", "true");
  await expect(primaryRows).toHaveCount(6);
  await expect(olderChat).toHaveAttribute("aria-current", "page");

  assert.equal((await page.evaluate(() => window.desktop.snapshot())).sessions.length, 4);
  for (const path of [first, second]) assert(!calls(path).some(call =>
    ["thread/start", "thread/resume", "turn/start"].includes(call.method)));
  await setGrouping(nav, "显示已归档");
  await expect(chat("已归档原生会话")).toBeVisible();
  await expect(chat("Codex 项目原生会话")).toHaveCount(0);
  await setGrouping(nav, "显示已归档");

  const history = join(first, ".native-history-fixture.json");
  const old = JSON.parse(readFileSync(history, "utf8"));
  old.threads.push({ ...native("newly-created", first, "外部刚创建的会话"), updatedAt: Date.now() });
  writeFileSync(history, JSON.stringify(old));
  await projectMenu();
  await page.getByRole("menuitem", { name: "刷新会话", exact: true }).click();
  await expect(chat("外部刚创建的会话")).toBeVisible();

  writeFileSync(history, "{broken");
  await projectMenu();
  await page.getByRole("menuitem", { name: "刷新会话", exact: true }).click();
  await expect(tree.getByRole("treeitem", { name: "未能读取 Codex 会话", exact: true }).first()).toBeVisible();
  await expect(chat("外部刚创建的会话")).toBeVisible();
  writeFileSync(history, JSON.stringify(old));
  await tree.getByRole("button", { name: "重试读取 minicode 的 Codex 会话", exact: true }).click();
  await expect(tree.getByRole("button", { name: "重试读取 minicode 的 Codex 会话", exact: true })).toHaveCount(0);

  await projectNode.click();
  await otherNode.click();
  await expect(projectNode).toHaveAttribute("aria-expanded", "false");
  await expect(otherNode).toHaveAttribute("aria-expanded", "false");
  await expect(folderLabels.first()).toBeInViewport({ ratio: 1 });
  await expect(folderLabels.last()).toBeInViewport({ ratio: 1 });
  const folderOrder = (await folderLabels.allTextContents()).map(label => label.trim());
  await folderLabels.last().click();
  await beginSort(folderLabels.last(), folderLabels.first());
  await expect(page.locator(".sort-preview")).toHaveText(folderOrder.at(-1));
  await expect.poll(() => tree.locator("[data-tree-sort-source]").count()).toBeGreaterThan(1);
  await shot("drag-project");
  await page.mouse.up();
  await expect(page.locator(".sort-preview")).toHaveCount(0);
  await expect.poll(async () => (await folderLabels.allTextContents()).map(label => label.trim())).toEqual([...folderOrder].reverse());
  for (const folder of [projectNode, otherNode]) {
    if (await folder.getAttribute("aria-expanded") === "false") await folder.click();
  }
  await expect(primaryRows).toHaveCount(6);

  await nav.getByRole("button", { name: "会话排序", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "手动排序", exact: true }).click();
  const firstTitles = await primaryRows.evaluateAll(elements => elements.map(el => el.getAttribute("aria-label")));
  await primaryRows.first().press('Alt+ArrowDown');
  await expect(primaryRows.first()).toHaveAttribute("aria-label", firstTitles[1]);

  const sessionMenu = page.getByRole("button", { name: "会话操作", exact: true });
  await sessionMenu.click();
  await page.getByRole("menuitem", { name: "置顶会话", exact: true }).click();
  await expect(tree.getByRole("treeitem", { name: "置顶", exact: true })).toBeVisible();
  const section = nav.getByRole("button", { name: "项目", exact: true });
  await section.click();
  await expect(projectNode).toHaveCount(0);
  await expect(olderChat).toBeVisible();
  await section.click();
  await expect(projectNode).toBeVisible();

  const agentChips = page.locator(".agent-status-item[data-agent]");
  const chipOrder = () => agentChips.evaluateAll(items => items.map(item => item.dataset.agent));
  await expect(agentChips).toHaveCount(3);
  const originalAgents = await chipOrder();
  await beginSort(agentChips.last(), agentChips.first(), true);
  await expect(page.locator(".sort-insertion")).toHaveAttribute("data-horizontal", "true");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".sort-preview")).toHaveCount(0);
  assert.deepEqual(await chipOrder(), originalAgents);
  await expect(page.locator(".agent-usage-popover")).toHaveCount(0);

  const reorderedAgents = [originalAgents.at(-1), ...originalAgents.slice(0, -1)];
  await page.emulateMedia({ colorScheme: "dark" });
  await beginSort(agentChips.last(), agentChips.first(), true);
  await shot("drag-agent");
  await page.mouse.up();
  await expect.poll(chipOrder).toEqual(reorderedAgents);
  await expect(page.locator(".agent-usage-popover")).toHaveCount(0);
  await page.emulateMedia({ colorScheme: "light" });

  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "Agent", exact: true }).click();
  const agentSettings = page.locator('.agent-settings [data-sort-group="已检测到"]');
  const settingsOrder = () => agentSettings.evaluateAll(items => items.map(item => item.dataset.sortId));
  await expect.poll(settingsOrder).toEqual(reorderedAgents);
  const savedAgents = [reorderedAgents.at(-1), ...reorderedAgents.slice(0, -1)];
  await beginSort(agentSettings.last(), agentSettings.first());
  await expect.poll(() => page.locator(".agent-setting[data-sort-source]").count()).toBe(1);
  await page.mouse.up();
  await expect.poll(settingsOrder).toEqual(savedAgents);
  await expect.poll(chipOrder).toEqual(savedAgents);
  await page.getByRole("button", { name: "返回应用", exact: true }).click();

  await otherNode.click();
  await expect(otherNode).toHaveAttribute("aria-expanded", "false");
  await shot("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("dark");
  await page.reload();
  await expect.poll(chipOrder).toEqual(savedAgents);
  await expect(otherNode).toHaveAttribute("aria-expanded", "false");
  await expect(primaryRows.first()).toHaveAttribute("data-native-id", "dsh-0");
  await expect(primaryRows.nth(1)).toHaveAttribute("aria-label", firstTitles[1]);
  await expect.poll(async () => (await folderLabels.allTextContents()).map(label => label.trim())).toEqual([...folderOrder].reverse());
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole("button", { name: "打开会话导航", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "会话", exact: true });
  const drawerTree = sheet.getByRole("tree", { name: "项目与会话", exact: true });
  const drawerRow = drawerTree.locator('.session-link').first();
  await drawerRow.hover();
  await expect(preview).toBeVisible();
  const bounds = await preview.boundingBox();
  assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
  await shot('session-hover-narrow');
  await drawerRow.click({ button: 'right' });
  await expect(context).toHaveAttribute('data-theme', 'dark');
  await expect(context.getByRole('menuitem', { name: '在分屏中打开' })).toHaveCount(0);
  await shot('session-menu-narrow');
  await page.keyboard.press('Escape');
  await expect(context).toBeHidden();
  await expect(sheet).toBeVisible();
  await expect(drawerTree.getByRole("treeitem", { name: "ai-tank", exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(drawerTree.getByRole("treeitem", { name: "置顶", exact: true })).toBeVisible();
  const drawerFolders = drawerTree.locator(".navigation-project-label[data-project-id]");
  await beginSort(drawerFolders.last(), drawerFolders.first());
  await expect(page.locator(".sort-overlay")).toHaveAttribute("data-theme", "dark");
  await shot("drag-narrow");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(sheet).toBeVisible();
  await verifyLines(drawerTree);
  await shot("narrow");
  await setGrouping(sheet, "按 Agent 分组");
  const drawerAgentIds = async () => (await readVirtualRows(treeViewport(sheet), '.navigation-agent-label'))
    .filter(row => row.project === p1.id).map(row => row.agent);
  await expect.poll(drawerAgentIds).toEqual(savedAgents);
  await verifyLines(drawerTree);
  await shot("grouped-narrow");
  await page.reload();
  await page.getByRole("button", { name: "打开会话导航", exact: true }).click();
  await expect.poll(drawerAgentIds).toEqual(savedAgents);
  const inactive = drawerTree.locator(`.session-link[data-session-id="${linked.id}"]`);
  await inactive.click({ button: 'right' });
  await context.getByRole('menuitem', { name: '重命名' }).click();
  const drawerField = titleField(drawerTree);
  await expect(drawerField).toBeFocused();
  await expect(drawerField).toHaveValue('本地标题保留');
  await shot('rename-narrow-dark');
  await drawerField.fill('取消改名');
  await drawerField.press('Escape');
  await expect(inactive).toHaveText('本地标题保留');
  await inactive.click({ button: 'right' });
  await context.getByRole('menuitem', { name: '重命名' }).click();
  await drawerField.fill('重命名另一条会话');
  await drawerField.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(drawerField).toBeFocused();
  await drawerField.press('Enter');
  await expect(inactive).toHaveText('重命名另一条会话');
  await inactive.click({ button: 'right' });
  await context.getByRole('menuitem', { name: '重命名' }).click();
  await drawerField.fill('  失焦保存  ');
  await sheet.getByRole('heading', { name: '会话', exact: true }).click();
  await expect(inactive).toHaveText('失焦保存');
  await inactive.click({ button: 'right' });
  await context.getByRole('menuitem', { name: '置顶' }).click();
  await expect(drawerTree.locator('.session-link').nth(1)).toHaveAttribute('data-session-id', linked.id);
  await inactive.click({ button: 'right' });
  await context.getByRole('menuitem', { name: '归档' }).click();
  await expect(inactive).toHaveCount(0);
  await expect(drawerTree.locator('[aria-current="page"]')).toHaveAttribute('data-native-id', 'dsh-0');
  await setGrouping(sheet, '显示已归档');
  await inactive.click({ button: 'right' });
  await context.getByRole('menuitem', { name: '恢复会话' }).click();
  await expect(inactive).toHaveCount(0);
  await setGrouping(sheet, '显示已归档');
  await expect(inactive).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 900 });
  // Run only the isolated test CLI configured above, while a different conversation is selected.
  assert.equal(await page.evaluate(async () => (await window.desktop.snapshot()).agents.find(a => a.id === 'codex').command), codex);
  await page.evaluate(id => window.desktop.send(id, 'navigation fixture'), linked.id);
  const completedGroup = root => root.locator('.agent-dock-group[data-group="completed"]');
  const badge = nav.locator('.agent-dock-badge[data-tone="completed"]');
  const linkedDot = tree.locator(`.session-link[data-session-id="${linked.id}"] [data-completed]`);
  await expect(badge).toContainText('已完成1', { timeout: 15000 });
  await expect(linkedDot).toBeVisible();
  await nav.locator('.agent-dock-disclosure').click();
  await expect(completedGroup(nav).locator('.agent-dock-row')).toHaveAttribute('data-session-id', linked.id);
  await expect(completedGroup(nav).locator('.agent-dock-dot')).toBeVisible();
  await expect(nav.locator(`.agent-dock-group[data-group="idle"] [data-session-id="${linked.id}"]`)).toHaveCount(0);
  await shot('completed-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await shot('completed-light');
  await page.reload();
  await expect(completedGroup(nav).locator('.agent-dock-row')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click();
  await completedGroup(sheet).evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(completedGroup(sheet).locator('.agent-dock-row')).toBeInViewport({ ratio: 1 });
  await shot('completed-narrow');
  await completedGroup(sheet).locator('.agent-dock-row').click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('.conversation-heading h1')).toHaveText('失焦保存');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(completedGroup(nav)).toHaveCount(0);
  await expect(linkedDot).toHaveCount(0);
  await expect(nav.locator(`.agent-dock-group[data-group="idle"] [data-session-id="${linked.id}"] .agent-dock-ring`)).toBeVisible();
  const rollout = join(account, 'sessions', 'external.jsonl');
  const fixture = JSON.parse(readFileSync(history, 'utf8'));
  const finished = native('finished', first, '外部任务已完成');
  finished.path = rollout;
  finished.updatedAt = Math.floor(Date.now() / 1000);
  writeFileSync(rollout, [
    { type: 'session_meta', payload: { id: finished.id, cwd: first } },
    { type: 'event_msg', timestamp: new Date().toISOString(), payload: { type: 'task_complete', turn_id: 'finished-turn' } },
  ].map(entry => JSON.stringify(entry)).join('\n') + '\n');
  fixture.threads.unshift(finished);
  writeFileSync(history, JSON.stringify(fixture));
  const refreshProject = async () => {
    await projectMenu();
    await page.getByRole('menuitem', { name: '刷新会话', exact: true }).click();
  };
  await refreshProject();
  await expect(completedGroup(nav)).toContainText(finished.name, { timeout: 10000 });
  const staleTime = new Date(Date.now() - 180000);
  utimesSync(rollout, staleTime, staleTime);
  finished.name = '外部任务刷新后';
  writeFileSync(history, JSON.stringify(fixture));
  await refreshProject();
  await expect(completedGroup(nav)).toContainText(finished.name, { timeout: 10000 });
  await completedGroup(nav).locator('.agent-dock-row').click();
  await expect(page.locator('.conversation-heading h1')).toHaveText(finished.name);
  await expect(completedGroup(nav)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kona.navigation.sessions')).completedUnread)).toEqual([]);
  assert.deepEqual(errors, []);
  report.passed = true;
  report.checks = [
    'Background completion, collapsed badge, reload, narrow drawer selection and return to idle',
    'External completion survives expired activity and clears on linking and viewing',
    'Virtual row limit, complete paged traversal, Home/End focus and preview dismissal on scroll',
    "Session summaries, right-click and keyboard menus, unread status, rename, pin, archive and restore without switching sessions",
    "Default Agent groups, independent collapse and pagination, and persisted view choice",
    "Sidebar Agent drag order reflects in status bar and drawer",
    "Project-wide activity order with Agent marks, five-row preview and ten-row pagination",
    "Independent project collapse, active older chat and search reveal",
    "Project and Agent drag previews, insertion, cancel, shared and persisted order",
    "Manual chat order, pinned chats and persisted preferences",
    "Keyboard tree navigation, native project scoping, archive and repeat-link behavior",
    "Native list refresh, errors, retry, desktop, dark and narrow drawer",
  ];
  console.log("PASS: project-wide session navigation and native pagination; protocol fixtures only.");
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
