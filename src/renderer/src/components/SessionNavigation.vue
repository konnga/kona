<script setup lang="ts">
import { computed } from 'vue'
import { BButton } from '@buddy-ui/vue'
import type { Session, Snapshot } from '../../../shared/protocol'

const props = defineProps<{ snapshot: Snapshot; activeId: string; archived: boolean; query: string }>()
const emit = defineEmits<{ select: [id: string]; create: [projectId: string] }>()
const states = { idle: '', starting: '启动中', running: '正在执行', awaiting: '等待确认', stopping: '正在停止', error: '运行失败' }
function agentName(session: Session) { return props.snapshot.agents.find(agent => agent.id === session.agentId)?.name ?? session.agentId }
const groups = computed(() => {
  const query = props.query.trim().toLowerCase()
  const taskTitles = new Map(props.snapshot.tasks?.flatMap(task => task.sessionIds.map(id => [id, task.title] as const)))
  return props.snapshot.projects.map(project => ({
    project,
    sessions: props.snapshot.sessions.filter(session => session.projectId === project.id && session.archived === props.archived
      && (!query || [session.title, taskTitles.get(session.id) ?? '', agentName(session), project.name, project.path].join('\n').toLowerCase().includes(query))),
  })).filter(group => group.sessions.length || (!props.archived && !query))
})
</script>
<template>
  <div class="project-session-list">
    <section v-for="group in groups" :key="group.project.id" class="project-sessions" :aria-label="`项目 ${group.project.name}`">
      <div class="project-sessions-heading">
        <h2 :title="group.project.path">{{ group.project.name }}</h2>
        <BButton v-if="!archived" variant="ghost" size="sm" :aria-label="`在 ${group.project.name} 新建会话`" @click="emit('create', group.project.id)">＋</BButton>
      </div>
      <div class="session-list">
        <BButton v-for="entry in group.sessions" :key="entry.id" variant="ghost" class="session-link"
          :aria-label="entry.title" :title="`${agentName(entry)} · ${entry.cwd}`"
          :data-current="entry.id === activeId || undefined" :aria-current="entry.id === activeId ? 'page' : undefined" @click="emit('select', entry.id)">
          <span class="session-link-copy"><span class="session-title">{{ entry.title }}</span><small>{{ agentName(entry) }}<template v-if="entry.worktree"> · 独立副本</template></small></span>
          <span v-if="states[entry.state]" class="activity-dot" :data-awaiting="entry.state === 'awaiting' || undefined" :data-error="entry.state === 'error' || undefined" :aria-label="states[entry.state]" :title="states[entry.state]" />
        </BButton>
      </div>
    </section>
    <p v-if="!groups.length && (query || archived)" class="sidebar-empty">{{ query ? '没有匹配的项目或会话' : '没有归档会话' }}</p>
  </div>
</template>
<style>
.project-session-list { display: grid; gap: 14px; }
.project-sessions { min-width: 0; }
.project-sessions-heading { display: flex; align-items: center; justify-content: space-between; padding: 0 4px 4px 12px; gap: 8px; }
.project-sessions-heading h2 { margin: 0; color: var(--au-text-secondary); font-size: 12px; font-weight: 600; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.session-link-copy { display: grid; min-width: 0; gap: 4px; }
.session-link-copy small { font-size: 11px; color: var(--au-text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.project-session-list .session-link { height: auto; padding-block: 9px; }
.activity-dot[data-error] { background: var(--au-danger); }
</style>
