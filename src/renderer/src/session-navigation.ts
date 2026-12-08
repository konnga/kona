import type { AgentId, Session, Snapshot } from "../../shared/protocol";
import type { NativeThread } from "../../shared/native-history";
import type { TreeNode } from "@buddy-ui/vue";
import { discoveryKey, type NativeDiscoveryState } from "./native-discovery";

export interface NavigationSession {
  key: string;
  title: string;
  cwd: string;
  updatedAt: number;
  session?: Session;
  thread?: NativeThread;
}
export type NavigationAgent = ReturnType<
  typeof navigationGroups
>[number]["agents"][number];
export type NavigationTreeNode = TreeNode &
  (
    | { kind: "project" }
    | { kind: "agent"; agent: NavigationAgent }
    | { kind: "session"; agent: NavigationAgent; row: NavigationSession }
    | { kind: "more" | "scan-error" | "open-error"; agent: NavigationAgent }
  ) & { agent?: NavigationAgent; row?: NavigationSession };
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
  return snapshot.projects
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
              title: session.title,
              cwd: session.cwd,
              updatedAt: session.updatedAt,
              session,
            }));
          if (scan)
            for (const thread of scan.threads) {
              // A native identity is scoped to the configured profile. Archived references stay archived.
              const linked = local.find(
                (session) =>
                  (session.profileId ?? "") === scan.profileId &&
                  session.nativeId === thread.id,
              );
              if (linked) {
                const row = rows.find(row => row.session?.id === linked.id);
                if (row) row.thread = thread;
                continue;
              }
              rows.push({
                key: `native:${scan.profileId}:${id}:${thread.id}`,
                title: thread.title,
                cwd: thread.cwd,
                updatedAt: thread.updatedAt,
                thread,
              });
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
          matches.sort(
            (a, b) => b.updatedAt - a.updatedAt || a.key.localeCompare(b.key),
          );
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
            (!query && group.scan && (group.scan.error || group.scan.cursor)),
        );
      return { project, agents };
    })
    .filter((group) => group.agents.length || (!archived && !query));
}
