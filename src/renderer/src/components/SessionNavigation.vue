<script setup lang="ts">
import { Plus } from "@lucide/vue";
import { computed, onUnmounted, ref } from "vue";
import { BButton, BTreeView } from "@buddy-ui/vue";
import SessionNavigationLabel from "./SessionNavigationLabel.vue";
import type { AgentId, Snapshot } from "../../../shared/protocol";
import type { NativeThread, NativeTurnActivity } from "../../../shared/native-history";
import type { NativeDiscoveryState } from "../native-discovery";
import {
  navigationGroups,
  type NavigationTreeNode,
} from "../session-navigation";

const props = defineProps<{
  snapshot: Snapshot;
  discovery: NativeDiscoveryState;
  activeId: string;
  archived: boolean;
  query: string;
  collapsed: Record<string, boolean>;
  opening: string;
  openError: { key: string; message: string } | null;
  available: boolean;
  observedActivity?: { sessionId: string; nativeId: string; activity: NativeTurnActivity } | null;
}>();
const emit = defineEmits<{
  select: [id: string];
  create: [projectId: string, agentId?: AgentId];
  openNative: [projectId: string, thread: NativeThread];
  refresh: [projectId: string, agentId?: AgentId];
  more: [projectId: string, agentId: AgentId];
  toggle: [key: string];
}>();
const expanded = (key: string) => !!props.query.trim() || !props.collapsed[key];
const now = ref(Date.now());
const clock = setInterval(() => { now.value = Date.now(); }, 1000);
onUnmounted(() => clearInterval(clock));
const groups = computed(() =>
  navigationGroups(
    props.snapshot,
    props.discovery,
    props.archived,
    props.query,
  ).map((group) => {
    const nodes = new Map<string, NavigationTreeNode>();
    const add = (node: NavigationTreeNode) => {
      nodes.set(node.id, node);
      return node;
    };
    const agents = group.agents.map((agent) => {
      const children = agent.rows.map((row) =>
        add({
          id: row.key,
          label: row.title,
          kind: "session",
          agent,
          row,
          disabled:
            !row.session &&
            (!props.available ||
              props.opening === row.key),
        }),
      );
      if (props.openError?.key === agent.key)
        children.push(
          add({
            id: `${agent.key}:open-error`,
            label: props.openError.message,
            kind: "open-error",
            agent,
            disabled: true,
          }),
        );
      if (agent.scan?.error)
        children.push(
          add({
            id: `${agent.key}:scan-error`,
            label: "未能读取原生会话",
            kind: "scan-error",
            agent,
          }),
        );
      if (agent.scan?.cursor)
        children.push(
          add({
            id: `${agent.key}:more`,
            label: `更多 ${agent.name} 会话`,
            kind: "more",
            agent,
            disabled:
              !props.available || agent.scan.loading || agent.scan.queued,
          }),
        );
      return add({
        id: agent.key,
        label: agent.name,
        kind: "agent",
        agent,
        children,
      });
    });
    const projectKey = `project:${group.project.id}`;
    const projectNode = add({
      id: projectKey,
      label: group.project.name,
      kind: "project",
      children: agents,
    });
    return {
      ...group,
      nodes,
      items: [projectNode],
      expanded: [
        ...(expanded(projectKey) ? [projectKey] : []),
        ...group.agents
          .filter((agent) => expanded(agent.key))
          .map((agent) => agent.key),
      ],
    };
  }),
);
const tree = computed(() => {
  const nodes = new Map<string, NavigationTreeNode>();
  const projectIds = new Map<string, string>();
  for (const group of groups.value)
    for (const [id, node] of group.nodes) {
      nodes.set(id, node);
      projectIds.set(id, group.project.id);
    }
  return {
    nodes,
    projectIds,
    items: groups.value.flatMap((group) => group.items),
    expanded: groups.value.flatMap((group) => group.expanded),
  };
});
function updateExpanded(ids: string[]) {
  if (props.query.trim()) return;
  for (const group of groups.value) {
    const projectKey = `project:${group.project.id}`;
    if (expanded(projectKey) !== ids.includes(projectKey))
      emit("toggle", projectKey);
    for (const agent of group.agents)
      if (expanded(agent.key) !== ids.includes(agent.key))
        emit("toggle", agent.key);
  }
}
function choose(
  nodes: Map<string, NavigationTreeNode>,
  projectIds: Map<string, string>,
  ids: string[],
) {
  const node = nodes.get(ids[0] ?? "");
  if (!node || node.disabled) return;
  const projectId = projectIds.get(node.id);
  if (node.kind === "project") emit("toggle", node.id);
  else if (node.kind === "agent" && node.agent) emit("toggle", node.agent.key);
  else if (node.kind === "more" && node.agent && projectId)
    emit("more", projectId, node.agent.id);
  else if (node.row?.session) emit("select", node.row.session.id);
  else if (node.row?.thread && projectId)
    emit("openNative", projectId, node.row.thread);
}
const projectName = (id: string) =>
  props.snapshot.projects.find((project) => project.id === id)?.name ?? "项目";
</script>
<template>
  <BTreeView
    v-if="tree.items.length"
    class="session-tree"
    show-lines
    :items="tree.items"
    :model-value="activeId ? [activeId] : []"
    :expanded="tree.expanded"
    label="项目与会话"
    @update:model-value="choose(tree.nodes, tree.projectIds, $event)"
    @update:expanded="updateExpanded($event)"
  >
    <template #label="{ item, selected, expanded }"
      ><SessionNavigationLabel
        :node="tree.nodes.get(item.id)!"
        :opening="opening"
        :selected="selected"
        :expanded="expanded"
        :now="now"
        :observed-activity="observedActivity && observedActivity.sessionId === tree.nodes.get(item.id)?.row?.session?.id && observedActivity.nativeId === tree.nodes.get(item.id)?.row?.session?.nativeId ? observedActivity.activity : undefined"
    /></template>
    <template #actions="{ item }">
      <BButton
        v-if="!archived && tree.nodes.get(item.id)?.kind === 'project'"
        variant="ghost"
        size="sm"
        icon-only
        class="project-tree-action"
        :aria-label="`在 ${projectName(tree.projectIds.get(item.id) ?? '')} 新建会话`"
        title="新会话"
        @click="emit('create', tree.projectIds.get(item.id)!)"
        ><Plus aria-hidden="true"
      /></BButton>
      <BButton
        v-if="!archived && tree.nodes.get(item.id)?.kind === 'agent'"
        variant="ghost"
        size="sm"
        icon-only
        :aria-label="`在 ${projectName(tree.projectIds.get(item.id) ?? '')} 新建 ${item.label} 会话`"
        title="新会话"
        @click="
          emit(
            'create',
            tree.projectIds.get(item.id)!,
            tree.nodes.get(item.id)?.agent?.id,
          )
        "
        ><Plus aria-hidden="true"
      /></BButton>
      <template v-if="tree.nodes.get(item.id)?.kind === 'scan-error'">
        <BButton
          size="sm"
          variant="ghost"
          :disabled="
            !available ||
            !!tree.nodes.get(item.id)?.agent?.scan?.loading ||
            !!tree.nodes.get(item.id)?.agent?.scan?.queued
          "
          :aria-label="`重试读取 ${projectName(tree.projectIds.get(item.id) ?? '')} 的 ${tree.nodes.get(item.id)?.agent?.name} 会话`"
          @click="
            emit(
              'refresh',
              tree.projectIds.get(item.id)!,
              tree.nodes.get(item.id)?.agent?.id,
            )
          "
          >重试</BButton
        >
        <details class="navigation-scan-details">
          <summary>详情</summary>
          {{ tree.nodes.get(item.id)?.agent?.scan?.error }}
        </details>
      </template>
    </template>
  </BTreeView>
  <p v-else-if="query || archived" class="sidebar-empty">
    {{ query ? "没有匹配的项目或会话" : "没有归档会话" }}
  </p>
</template>
<style>
.session-tree.au-tree {
  --au-tree-toggle-size: 12px;
  border: 0;
  border-radius: 0;
  background: transparent;
}
.session-tree .au-tree-scroll {
  max-height: none;
}
.session-tree .au-tree-item {
  gap: 6px;
  padding-block: 3px;
  padding-inline-end: 4px;
  font-size: 13px;
  font-weight: 400;
}
.session-tree .au-tree-item[aria-selected="true"] {
  color: var(--au-text);
  font-weight: 400;
}
.navigation-agent-label {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
  font-weight: 500;
  color: var(--au-text-secondary);
}
.navigation-agent-label .agent-icon {
  width: 16px;
  height: 16px;
  flex: none;
}
.navigation-agent-label > span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.navigation-project-label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--au-text-secondary);
  font-size: 16px;
  font-weight: 500;
}
.navigation-project-label > svg {
  width: 16px;
  height: 16px;
  flex: none;
  stroke-width: 1.8;
}
.navigation-project-label > span {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.session-tree .au-tree-item:has(.navigation-project-label) {
  gap: 6px;
  padding-block: 5px;
  padding-inline-end: 0;
}
.session-tree .au-tree-item:has(.navigation-project-label) > .au-tree-actions {
  gap: 2px;
}
.session-tree .navigation-project-label {
  gap: 4px;
}
.session-tree .project-tree-action.au-button {
  width: 24px;
  min-width: 24px;
  height: 28px;
  min-height: 28px;
  padding: 4px;
}
.session-tree .project-tree-action .lucide {
  width: 15px;
  height: 15px;
}
.session-tree .navigation-session-label.session-link {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  min-width: 0;
  min-height: 0;
  height: auto;
  background: transparent;
  color: inherit;
  font-weight: 400;
}
.session-link-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
  flex: 1;
}
.session-tree .navigation-session-spinner {
  flex: none;
  margin-left: auto;
  margin-right: 4px;
  color: var(--au-text-secondary);
  width: 12px;
  height: 12px;
}
.session-link-copy small {
  font-size: 12px;
  color: var(--au-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.activity-dot[data-error] {
  background: var(--au-danger);
}
.navigation-scan-error {
  font-size: 12px;
  color: var(--au-text-secondary);
  overflow-wrap: anywhere;
}
.session-tree .au-tree-item:has(.navigation-scan-error) {
  flex-wrap: wrap;
}
.session-tree .au-tree-item:has(.navigation-scan-error) > .au-tree-label {
  flex-basis: calc(100% - 24px);
}
.session-tree .au-tree-item:has(.navigation-scan-error) > .au-tree-actions {
  flex-wrap: wrap;
  flex-shrink: 1;
  min-width: 0;
  max-width: 100%;
}
.navigation-scan-details {
  font-size: 12px;
  color: var(--au-text-secondary);
  overflow-wrap: anywhere;
}
.navigation-scan-details[open] {
  flex-basis: 100%;
}
.navigation-more {
  color: var(--au-text-secondary);
  font-size: 12px;
}
</style>
