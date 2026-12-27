import type { AgentId, Project, Session, Snapshot } from "@kona/shared/protocol";
import { isAutoNativeSessionTitle, normalizeNativeTitle, type NativeThread } from "@kona/shared/native-history";
import { SCRATCH_PROJECT_ID, SCRATCH_PROJECT_NAME, isScratchProject } from "@kona/shared/workspace";
import type { TreeNode } from "@buddy-ui/vue";
import { discoveryKey, type NativeDiscoveryState } from "./native-discovery";

export interface NavigationSession {
  key: string;
  orderKey: string;
  agentId: AgentId;
  title: string;
  cwd: string;
  createdAt: number;
  updatedAt: number;
  session?: Session;
  thread?: NativeThread;
}
export type NavigationAgent = ReturnType<
  typeof navigationGroups
>[number]["agents"][number];
export type NavigationProject = ReturnType<typeof navigationGroups>[number];
export type NavigationTreeNode = TreeNode & (
  | { kind: 'pinned' }
  | { kind: 'project' | 'open-error'; projectId: string }
  | { kind: 'agent'; projectId: string; agent: NavigationAgent }
  | { kind: 'session'; projectId: string; row: NavigationSession; pinned: boolean }
  | { kind: 'more'; projectId: string; agentId?: AgentId }
  | { kind: 'scan-error'; projectId: string; agent: NavigationAgent }
);
export type SessionNode = Extract<NavigationTreeNode, { kind: 'session' }>;
export type SessionRowAction = { rename: string } | 'pin' | 'unread' | 'read' | 'archive' | 'restore' | 'delete' | 'fork' | 'split';

export const recentSessionLimit = 5;
export const additionalSessionLimit = 10;
export const agentNavigationKey = (projectId: string, agentId: AgentId) => 'agent:' + discoveryKey(projectId, agentId);
export const nativeNavigationKey = (projectId: string, agentId: AgentId, profileId: string, nativeId: string) =>
  `native:${JSON.stringify([projectId, agentId, profileId, nativeId])}`;

function recentFirst(a: NavigationSession, b: NavigationSession) {
  return b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.key.localeCompare(b.key);
}
function nativeActivityAt(thread: NativeThread) {
  return Math.max(thread.updatedAt || thread.createdAt, thread.activity?.updatedAt ?? 0);
}

export function sidebarProjects(projects: NavigationProject[], order: readonly string[]) {
  const byId = new Map(projects.map(project => [project.project.id, project]));
  const saved = order.flatMap(id => {
    const project = byId.get(id);
    byId.delete(id);
    return project ? [project] : [];
  });
  return [...byId.values(), ...saved];
}

export function sidebarSessions(rows: NavigationSession[], order: readonly string[]) {
  const positions = new Map(order.map((id, index) => [id, index]));
  return [...rows].sort((a, b) =>
    (positions.get(a.orderKey) ?? positions.get(a.key) ?? order.length) -
      (positions.get(b.orderKey) ?? positions.get(b.key) ?? order.length) ||
    b.createdAt - a.createdAt || a.key.localeCompare(b.key),
  );
}

export function sessionPreview(rows: NavigationSession[], limit: number, activeId: string, hasOlder: boolean) {
  if (rows.length <= limit + Number(!hasOlder)) return rows;
  const preview = rows.slice(0, limit);
  const active = rows.findIndex(row => row.key === activeId);
  if (active >= limit) preview.push(rows[active]!);
  return !hasOlder && rows.length === preview.length + 1 ? rows : preview;
}

export function moveNavigationItem<T extends string>(order: readonly T[], id: T, target: T, after: boolean) {
  if (id === target || !order.includes(id) || !order.includes(target)) return order;
  const next = order.filter(key => key !== id);
  next.splice(next.indexOf(target) + Number(after), 0, id);
  return next;
}

export function replaceNavigationOrder<T extends string>(current: readonly T[], order: readonly T[]) {
  const subset = new Set(order);
  let index = 0;
  return current.map(id => subset.has(id) ? order[index++]! : id);
}
export function navigationGroups(
  snapshot: Snapshot,
  discovery: NativeDiscoveryState,
  archived: boolean,
  search: string,
) {
  const query = search.trim().toLocaleLowerCase();
  const taskTitles = new Map(
    snapshot.tasks?.flatMap((task) =>
      task.sessionIds.map((id) => [id, task.title] as const),
    ),
  );
  const hasScratch = snapshot.sessions.some(
    (session) => isScratchProject(session.projectId) && session.archived === archived,
  );
  const projectList: Project[] = [
    ...(hasScratch ? [{ id: SCRATCH_PROJECT_ID, path: "", name: SCRATCH_PROJECT_NAME, createdAt: 0 }] : []),
    ...snapshot.projects,
  ];
  return projectList
    .map((project) => {
      const ids = [
        ...new Set<AgentId>([
          ...snapshot.agents.map((agent) => agent.id),
          ...snapshot.sessions
            .filter((session) => session.projectId === project.id)
            .map((session) => session.agentId),
        ]),
      ];
      const agents = ids
        .map((id) => {
          const agent = snapshot.agents.find((agent) => agent.id === id),
            name = agent?.name ?? id;
          const scan = archived
            ? undefined
            : discovery[discoveryKey(project.id, id)];
          const local = snapshot.sessions.filter(
            (session) =>
              session.projectId === project.id && session.agentId === id,
          );
          const rows: NavigationSession[] = local
            .filter((session) => session.archived === archived)
            .map((session) => ({
              key: session.id,
              orderKey: session.nativeId && session.nativeLinked
                ? nativeNavigationKey(project.id, id, session.profileId ?? '', session.nativeId)
                : session.id,
              agentId: id,
              title: session.title,
              cwd: session.cwd,
              createdAt: session.createdAt,
              updatedAt: session.updatedAt || session.createdAt,
              session,
            }));
          if (scan) {
            const hiddenNative = new Set(snapshot.hiddenNativeThreads ?? []);
            for (const thread of scan.threads) {
              // A native identity is scoped to the configured profile. Archived references stay archived.
              const linked = local.find(
                (session) =>
                  (session.profileId ?? "") === scan.profileId &&
                  session.nativeId === thread.id,
              );
              if (linked) {
                const row = rows.find(row => row.session?.id === linked.id);
                if (row) {
                  row.thread = thread;
                  const nativeTitle = normalizeNativeTitle(thread.title);
                  if (nativeTitle && isAutoNativeSessionTitle(row.title, id)) row.title = nativeTitle;
                  const nativeAt = nativeActivityAt(thread);
                  // An imported reference gets a new local timestamp even if the source chat is old.
                  if (linked.nativeLinked && linked.updatedAt === linked.createdAt) row.updatedAt = nativeAt;
                  else row.updatedAt = Math.max(row.updatedAt, nativeAt);
                  if (linked.nativeLinked) row.createdAt = thread.createdAt;
                }
                continue;
              }
              const key = nativeNavigationKey(project.id, id, scan.profileId, thread.id);
              if (hiddenNative.has(key)) continue;
              rows.push({
                key,
                orderKey: key,
                agentId: id,
                title: thread.title,
                cwd: thread.cwd,
                createdAt: thread.createdAt,
                updatedAt: nativeActivityAt(thread),
                thread,
              });
            }
          }
          const matches = rows.filter(
            (row) =>
              !query ||
              [
                row.title,
                row.session ? (taskTitles.get(row.session.id) ?? "") : "",
                name,
                project.name,
                project.path,
              ]
                .join("\n")
                .toLocaleLowerCase()
                .includes(query),
          );
          matches.sort(recentFirst);
          return {
            id,
            name,
            key: discoveryKey(project.id, id),
            rows: matches,
            scan,
          };
        })
        .filter(
          (group) =>
            group.rows.length ||
            (!query && !!group.scan?.cursor),
        );
      return { project, agents, rows: agents.flatMap(agent => agent.rows).sort(recentFirst) };
    })
    .filter((group) => group.agents.length || (!archived && !query && !isScratchProject(group.project.id)));
}
