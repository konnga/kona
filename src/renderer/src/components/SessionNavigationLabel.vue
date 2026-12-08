<script setup lang="ts">
import { computed } from "vue";
import { Folder, FolderOpen } from "@lucide/vue";
import { BButton, BSpinner } from "@buddy-ui/vue";
import AgentIcon from "./AgentIcon.vue";
import type { NavigationTreeNode } from "../session-navigation";
const props = defineProps<{
  node: NavigationTreeNode;
  opening: string;
  selected: boolean;
  expanded: boolean;
}>();
const row = computed(() => props.node.row);
const states = {
  idle: "",
  starting: "启动中",
  running: "正在执行",
  awaiting: "等待确认",
  stopping: "正在停止",
  error: "运行失败",
};
const activity = computed(() =>
  row.value?.session
    ? states[row.value.session.state]
    : row.value?.thread?.active
      ? "原生会话运行中"
      : "",
);
const active = computed(() =>
  props.opening === props.node.id ||
    ['starting', 'running', 'stopping'].includes(row.value?.session?.state ?? '') ||
    !!row.value?.thread?.active,
);
const spinnerLabel = computed(() =>
  props.opening === props.node.id ? '正在打开会话' : activity.value,
);
</script>
<template>
  <span
    v-if="node.kind === 'project'"
    class="navigation-project-label"
    :title="node.label"
  >
    <FolderOpen v-if="expanded" aria-hidden="true" />
    <Folder v-else aria-hidden="true" />
    <span>{{ node.label }}</span>
  </span>
  <span
    v-else-if="node.kind === 'agent'"
    class="navigation-agent-label"
    :data-agent-id="node.agent?.id"
    :title="node.label"
  >
    <AgentIcon v-if="node.agent" :agent="node.agent.id" /><span>{{
      node.label
    }}</span>
  </span>
  <BButton
    v-else-if="node.kind === 'session'"
    variant="ghost"
    class="session-link navigation-session-label"
    :tabindex="-1"
    :disabled="!!node.disabled"
    :aria-label="node.label"
    :aria-current="selected ? 'page' : undefined"
    :data-agent-id="node.agent?.id"
    :data-native-id="row?.thread?.id ?? row?.session?.nativeId ?? undefined"
    :title="
      row?.thread?.active
        ? '原生会话仍在运行，请先在原客户端结束任务'
        : row?.cwd
    "
  >
    <span class="session-link-copy"
      ><span class="session-title">{{ node.label }}</span
      ><small v-if="row?.session?.worktree">独立副本</small></span
    >
    <BSpinner v-if="active" size="sm" :label="spinnerLabel || '会话运行中'" class="navigation-session-spinner" />
    <span
      v-else-if="activity"
      class="activity-dot"
      :data-awaiting="row?.session?.state === 'awaiting' || undefined"
      :data-error="row?.session?.state === 'error' || undefined"
      :aria-label="activity"
      :title="activity"
    />
  </BButton>
  <span
    v-else
    :class="node.kind === 'more' ? 'navigation-more' : 'navigation-scan-error'"
    :data-agent-id="node.agent?.id"
    :role="
      node.kind === 'open-error'
        ? 'alert'
        : node.kind === 'scan-error'
          ? 'status'
          : undefined
    "
    :title="node.agent?.scan?.error"
    >{{ node.label }}</span
  >
</template>
