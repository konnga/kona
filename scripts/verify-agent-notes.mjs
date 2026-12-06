// Adapted from ../duanju/scripts/verify-agent-notes.mjs; see .agents/notes/README.md.
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const lifecycles = ['proposed', 'implemented', 'rejected', 'archived'];
const classes = ['feature', 'bug-fix', 'simplification', 'architecture', 'process', 'testing'];
const sections = {
  proposed: ['Problem', 'Proposal', 'Alternatives considered', 'Acceptance criteria', 'Risks'],
  implemented: ['Problem', 'Decision', 'Alternatives considered', 'Consequences'],
  rejected: ['Problem', 'Proposal', 'Alternatives considered'],
};
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

function withoutCode(text) {
  let fence;
  return text.split('\n').map(line => {
    const start = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (new RegExp(`^\\s{0,3}${fence.char}{${fence.length},}\\s*$`).test(line)) fence = undefined;
      return '';
    }
    if (start) { fence = { char: start[1][0], length: start[1].length }; return ''; }
    return line.replace(/(`+).*?\1/g, '');
  }).join('\n');
}

/** Read-only repository documentation check; callers may supply a temporary Git repository. */
export function verifyAgentNotes(repository) {
  const root = resolve(repository, '.agents/notes'), errors = [], documents = [];
  const fail = (path, message) => errors.push(`${relative(repository, path)}: ${message}`);
  function walk(directory, parts = []) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name), next = [...parts, entry.name];
      if (entry.isDirectory()) {
        if (parts.length === 0 && lifecycles.includes(entry.name) || parts.length === 1 && classes.includes(entry.name)) walk(path, next);
        else fail(path, '目录应为 {状态}/{类别}，不接受未知状态、类别或更深层目录');
      } else if (!entry.isFile()) fail(path, '仅支持普通 Markdown 文件，不接受符号链接');
      else if ((parts.length === 0 && ['README.md', 'AGENTS.md'].includes(entry.name)) || (parts.length === 1 && entry.name === 'AGENTS.md')) documents.push({ path });
      else if (parts.length === 2 && /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(entry.name)) documents.push({ path, lifecycle: parts[0], date: entry.name.slice(0, 10) });
      else fail(path, '文件应为 {状态}/{类别}/YYYY-MM-DD-topic-title.md；不维护集中式索引');
    }
  }
  try { walk(root); } catch (error) { fail(root, `无法读取 notes：${error.message}`); }
  for (const doc of documents) {
    const text = readFileSync(doc.path, 'utf8'), lines = text.split('\n'), body = withoutCode(text);
    if (doc.lifecycle) {
      const archived = doc.lifecycle === 'archived', lifecycle = archived ? 'implemented' : doc.lifecycle;
      if (!validDate(doc.date)) fail(doc.path, '文件名日期无效');
      if (!/^# Agent Note: \S.*$/.test(lines[0] ?? '') || lines[1] !== '') fail(doc.path, '开头应为 # Agent Note: 标题，随后空行');
      const status = lifecycle === 'rejected' ? /^Status: rejected — \S.*$/ : new RegExp(`^Status: ${lifecycle}$`);
      if (!status.test(lines[2] ?? '')) fail(doc.path, 'Status 必须与目录一致，rejected 需要一行原因');
      if (archived) {
        const date = lines[3]?.match(/^Archived: (\d{4}-\d{2}-\d{2})$/)?.[1];
        if (!date || !validDate(date) || date < doc.date || lines[4] !== '') fail(doc.path, '归档需要有效 Archived 日期且不早于提出日期，随后空行');
        continue; // Historical text and its outgoing links remain frozen.
      }
      if (lines[3] !== '') fail(doc.path, 'Status 后应有空行');
      if (/^Archived:/m.test(body)) fail(doc.path, '活跃记录不能包含 Archived 元数据');
      const headings = [...body.matchAll(/^## (.+)$/gm)].map(match => match[1]);
      if (headings[0] !== 'Problem') fail(doc.path, '正文第一个二级标题应为 Problem');
      let last = -1;
      for (const heading of sections[lifecycle]) {
        const index = headings.indexOf(heading);
        if (index === -1 || index <= last || headings.filter(value => value === heading).length !== 1) fail(doc.path, `缺少、重复或顺序错误的章节：${heading}`);
        last = Math.max(last, index);
      }
      if (lifecycle === 'implemented' && headings.some(heading => ['Proposal', 'Plan', 'Migration plan', 'Acceptance criteria'].includes(heading))) fail(doc.path, '已实施记录应改写为实际决定，不保留提案/计划/验收标准章节');
    }
    // Inline and reference Markdown links; external URLs and anchors are not fetched.
    const links = [
      ...[...body.matchAll(/\[[^\]\n]*\]\(\s*(<[^>]+>|[^\s)]+)(?:\s+"[^"]*")?\s*\)/g)].map(match => match[1]),
      ...[...body.matchAll(/^\s*\[[^\]\n]+\]:\s*(<[^>]+>|\S+)/gm)].map(match => match[1]),
    ];
    for (const link of links) {
      const url = link.replace(/^<|>$/g, '');
      if (!url || /^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(url)) continue;
      try {
        const target = resolve(dirname(doc.path), decodeURIComponent(url.split(/[?#]/)[0]));
        statSync(target);
      } catch { fail(doc.path, `本地链接不存在或编码无效：${link}`); }
    }
  }
  let archiveBaseline = 'unavailable';
  const git = args => execFileSync('git', args, { cwd: repository, env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const gitRoot = git(['rev-parse', '--show-toplevel']).toString().trim();
    if (realpathSync(gitRoot) !== realpathSync(repository)) throw new Error('检查目录不是 Git 仓库根目录，无法确认归档路径');
    let hasHead = false;
    try { git(['rev-parse', '--verify', '--quiet', 'HEAD']); hasHead = true; }
    catch (error) { if (error.status !== 1) throw error; }
    archiveBaseline = hasHead ? 'verified' : 'no-head';
    if (hasHead) {
      const paths = git(['ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', '.agents/notes/archived/']).toString().split('\0').filter(path => /^\.agents\/notes\/archived\/[^/]+\/[^/]+\.md$/.test(path));
      for (const path of paths) {
        const absolute = resolve(repository, path), original = git(['show', `HEAD:${path}`]);
        try { if (!original.equals(readFileSync(absolute))) fail(absolute, '已提交归档不可修改；新事实应写入活跃文档'); }
        catch { fail(absolute, '已提交归档不可删除或移动'); }
      }
    }
  } catch (error) {
    if (error.status === 128 && error.stderr?.toString().includes('not a git repository')) archiveBaseline = 'no-git';
    else { archiveBaseline = 'unavailable'; errors.push(`无法核对 Git 归档基线：${error.message}`); }
  }
  return { notes: documents.filter(doc => doc.lifecycle).length, errors, archiveBaseline };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const result = verifyAgentNotes(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
  if (result.errors.length) { console.error(result.errors.join('\n')); process.exitCode = 1; }
  else {
    console.log(`Agent Notes: ${result.notes} 条记录，目录、格式与本地链接检查通过。`);
    if (result.archiveBaseline === 'verified') console.log('Git HEAD 归档不可变性检查通过。');
    else console.log(`归档不可变性未核验：${result.archiveBaseline === 'no-git' ? '尚未初始化 Git' : '尚无 Git HEAD'}。`);
  }
}
