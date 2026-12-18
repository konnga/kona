<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, ref, watchEffect } from "vue";
import { AlertCircle, Folder, FolderOpen, MessageSquare, Pin } from "@lucide/vue";
import { BButton, BSpinner } from "@buddy-ui/vue";
import AgentIcon from "./AgentIcon.vue";
import { isScratchProject } from "../../../shared/workspace";
import type { NavigationTreeNode } from "../session-navigation";
import type { NativeTurnActivity } from '../../../shared/native-history';
const props = defineProps<{
  node: NavigationTreeNode;
  opening: string;
  selected: boolean;
  expanded: boolean;
  grouped: boolean;
  observedActivity?: { sessionId: string; nativeId: string; activity: NativeTurnActivity } | null | undefined;
  completedUnread?: boolean;
}>();
const row = computed(() => props.node.kind === 'session' ? props.node.row : undefined);
const states = liveI18n(() => ({
  idle: "",
  starting: t('启动中'),
  running: t('正在执行'),
  awaiting: t('等待确认'),
  stopping: t('正在停止'),
  error: t('运行失败'),
}));
const externalActive = ref(false);
watchEffect((onCleanup) => {
  const thread = row.value?.thread;
  const observation = props.observedActivity;
  const observed = observation && observation.sessionId === row.value?.session?.id &&
    observation.nativeId === row.value?.session?.nativeId ? observation.activity : undefined;
  const latest = observed && (!thread?.activity || observed.observedAt >= thread.activity.observedAt) ? observed : thread?.activity;
  // Only a running native turn needs a wake-up when its activity expires.
  const remaining = latest?.state === 'running' ? latest.updatedAt + 120_000 - Date.now() : 0;
  externalActive.value = latest ? remaining > 0 : !!thread?.active;
  if (remaining > 0) {
    const timer = setTimeout(() => { externalActive.value = false }, remaining);
    onCleanup(() => clearTimeout(timer));
  }
});
const activity = computed(() => {
  const local = row.value?.session?.state;
  return local && local !== 'idle' ? states[local] : externalActive.value ? t('原生会话运行中') : '';
});
const active = computed(() =>
  props.opening === props.node.id ||
    ['starting', 'running', 'stopping'].includes(row.value?.session?.state ?? '') ||
    ((!row.value?.session || row.value.session.state === 'idle') && externalActive.value),
);
const spinnerLabel = computed(() =>
  props.opening === props.node.id ? t('正在打开会话') : activity.value,
);
</script>
<template>
  <span
    v-if="node.kind === 'project'"
    class="navigation-project-label"
    :title="node.label"
    :data-project-id="node.projectId"
  >
    <MessageSquare v-if="isScratchProject(node.projectId)" aria-hidden="true" />
    <FolderOpen v-else-if="expanded" aria-hidden="true" />
    <Folder v-else aria-hidden="true" />
    <span>{{ node.label }}</span>
  </span>
  <span
    v-else-if="node.kind === 'pinned'"
    class="navigation-project-label navigation-pinned-label"
  ><Pin aria-hidden="true" />{{ node.label }}</span>
  <span
    v-else-if="node.kind === 'agent'"
    class="navigation-agent-label"
    :title="node.label"
    :data-project-id="node.projectId"
    :data-agent-id="node.agent.id"
  ><AgentIcon :agent="node.agent.id" /><span>{{ node.label }}</span></span>
  <BButton
    v-else-if="node.kind === 'session'"
    variant="ghost"
    class="session-link navigation-session-label"
    :tabindex="-1"
    :disabled="!!node.disabled"
    :aria-label="node.label"
    :aria-current="selected ? 'page' : undefined"
    :data-agent-id="node.row.agentId"
    :data-project-id="node.projectId"
    :data-session-id="row?.session?.id"
    :data-native-id="row?.thread?.id ?? row?.session?.nativeId ?? undefined"
  >
    <AgentIcon v-if="!grouped || node.pinned" :agent="node.row.agentId" />
    <span class="session-link-copy"
      ><span class="session-title">{{ node.label }}</span
      ><small v-if="row?.session?.worktree">{{ t('独立副本') }}</small></span
    >
    <BSpinner v-if="active" size="sm" :label="spinnerLabel || t('会话运行中')" class="navigation-session-spinner" />
    <span
      v-else-if="activity"
      class="activity-dot"
      :data-awaiting="row?.session?.state === 'awaiting' || undefined"
      :data-error="row?.session?.state === 'error' || undefined"
      :aria-label="activity"
    />
    <span
      v-else-if="completedUnread"
      class="activity-dot"
      data-completed
      :aria-label="t('未读')"
    />
  </BButton>
  <BButton
    v-else-if="node.kind === 'more'"
    variant="ghost"
    class="navigation-more"
    :tabindex="-1"
    :disabled="!!node.disabled"
    :data-project-id="node.projectId"
    :data-agent-id="node.agentId"
  >{{ node.label }}</BButton>
  <span
    v-else
    class="navigation-scan-error"
    :data-agent-id="node.kind === 'scan-error' ? node.agent.id : undefined"
    :role="
      node.kind === 'open-error'
        ? 'alert'
        : node.kind === 'scan-error'
          ? 'status'
          : undefined
    "
    :title="node.kind === 'scan-error' ? node.agent.scan?.error : undefined"
    ><AlertCircle v-if="node.kind === 'scan-error'" class="navigation-scan-icon" aria-hidden="true" /><span>{{ node.kind === 'scan-error' ? t('读取失败') : node.label }}</span></span
  >
</template>
