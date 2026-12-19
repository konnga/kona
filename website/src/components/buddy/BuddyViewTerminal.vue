<script setup lang="ts">
import { ref } from 'vue'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import { GitBranch, Terminal } from '@lucide/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'

const props = defineProps<{
  lang: Locale
}>()

const emit = defineEmits<{
  selectTab: [tab: WorkbenchShotId]
}>()

const zh = props.lang === 'zh'
const cmdInput = ref('')

interface TermLine {
  cls: 'cmd' | 'ok' | 'err' | 'dim' | 'sp'
  text: string
}

const lines = ref<TermLine[]>([
  { cls: 'cmd', text: 'git status -sb' },
  { cls: 'ok', text: '## main' },
  { cls: 'err', text: ' M src/auth/refresh-queue.ts' },
  { cls: 'err', text: ' M src/service/worktree.ts' },
  { cls: 'sp', text: '' },
  { cls: 'cmd', text: 'pnpm test tests/auth-refresh.test.ts' },
  { cls: 'ok', text: '  ✓ RefreshQueue > deduplicates concurrent token refreshes (14ms)' },
  { cls: 'ok', text: '  ✓ worktree > guards .kona/worktrees prefix (8ms)' },
  { cls: 'dim', text: '2 passing · main untouched' },
])

function runCmd(raw: string) {
  const clean = raw.trim()
  if (!clean) return
  if (clean === 'clear') {
    lines.value = []
    return
  }
  lines.value.push({ cls: 'cmd', text: clean })
  if (clean.includes('test')) {
    lines.value.push(
      { cls: 'ok', text: '  ✓ RefreshQueue > deduplicates concurrent token refreshes (12ms)' },
      { cls: 'ok', text: '  ✓ worktree > guards .kona/worktrees prefix (7ms)' },
      { cls: 'dim', text: '2 passing · exit 0' },
    )
  } else if (clean.includes('git')) {
    lines.value.push(
      { cls: 'ok', text: '## main...origin/main' },
      { cls: 'err', text: ' M src/auth/refresh-queue.ts' },
      { cls: 'err', text: ' M src/service/worktree.ts' },
    )
  } else if (clean.includes('kona') || clean.includes('status')) {
    lines.value.push(
      { cls: 'ok', text: '● daemon pid 48219 · active (survives window close)' },
      { cls: 'dim', text: '● 3 isolated worktrees · 1 PTY attached' },
    )
  } else if (clean === 'help') {
    lines.value.push({ cls: 'dim', text: 'Available commands: pnpm test, git status, kona status, clear' })
  } else {
    lines.value.push({ cls: 'dim', text: `zsh: executed "${clean}" (0ms)` })
  }
}

function submit() {
  runCmd(cmdInput.value)
  cmdInput.value = ''
}
</script>

<template>
  <div class="bvt">
    <div class="bvt-top">
      <div class="bvt-head">
        <strong>{{ zh ? '排查认证刷新竞态与 Worktree 清理边界' : 'Fix token refresh race & worktree cleanup guards' }}</strong>
        <span class="bvt-br"><GitBranch :size="11" /> main* M2</span>
      </div>

      <div class="bvt-card">
        <div class="bvt-crow">
          <span class="bvt-pm">±</span>
          <strong>{{ zh ? '改动 2 个文件' : '2 files changed' }}</strong>
          <BButton variant="secondary" size="sm" class="bvt-cbtn" @click="emit('selectTab', 'diff')">
            {{ zh ? '查看变更' : 'Review diff' }}
          </BButton>
        </div>
        <div class="bvt-cfiles">
          <code>src/service/worktree.ts</code>
          <code>src/auth/refresh-queue.ts</code>
        </div>
      </div>

      <div class="bvt-mcomp">
        <span>{{ zh ? '描述你的任务… (/ 命令，@ 引用)' : 'Describe your task… (/ commands, @ mention)' }}</span>
        <span class="bvt-mpill"><BrandSvg brand="claude" :size="12" /> Claude Code · sonnet-4-5</span>
      </div>
    </div>

    <div class="bvt-drawer">
      <div class="bvt-tabbar">
        <span class="bvt-tab"><Terminal :size="12" /> <strong>kona</strong></span>
        <code class="bvt-cwd">~/code/kona</code>
        <div class="bvt-qcmds">
          <BButton variant="secondary" size="sm" @click="runCmd('pnpm test tests/auth-refresh.test.ts')">pnpm test</BButton>
          <BButton variant="secondary" size="sm" @click="runCmd('git status -sb')">git status</BButton>
          <BButton variant="secondary" size="sm" @click="runCmd('kona status')">kona status</BButton>
        </div>
      </div>

      <BScrollArea class="bvt-scroll" :label="zh ? '终端输出' : 'Terminal output'">
        <div class="bvt-screen">
          <div v-for="(l, idx) in lines" :key="idx" :class="l.cls">
            <template v-if="l.cls === 'cmd'"><span class="pr">$</span> {{ l.text }}</template>
            <template v-else-if="l.cls !== 'sp'">{{ l.text }}</template>
          </div>
        </div>
      </BScrollArea>

      <form class="bvt-form" @submit.prevent="submit">
        <span class="bvt-prompt">kona <b>main</b> ›</span>
        <input
          v-model="cmdInput"
          type="text"
          class="bvt-input"
          :placeholder="zh ? '输入命令（试试 help / git status / pnpm test / clear）回车执行…' : 'Type a command (try help / git status / pnpm test / clear) and press Enter…'"
          autocomplete="off"
          spellcheck="false"
          data-buddy-pty-input
        />
      </form>
    </div>
  </div>
</template>

<style scoped>
.bvt {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--au-bg);
}

.bvt-top {
  flex: none;
  padding: 13px 20px;
  display: grid;
  gap: 9px;
  border-bottom: 1px solid var(--au-line);
}
.bvt-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; color: var(--au-text); }
.bvt-br { display: inline-flex; align-items: center; gap: 4px; font-family: var(--au-font-mono); font-size: 11px; font-weight: 600; color: var(--au-accent-text); }

.bvt-card {
  padding: 8px 12px;
  border-radius: 11px;
  border: 1px solid var(--au-line);
  background: var(--au-surface);
  display: grid;
  gap: 5px;
}
.bvt-crow { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--au-text); }
.bvt-pm { width: 18px; height: 18px; border-radius: 5px; background: var(--au-surface-muted); display: inline-grid; place-items: center; font-family: var(--au-font-mono); font-size: 11px; }
.bvt-cbtn { margin-left: auto; }
.bvt-cfiles { display: flex; gap: 10px; flex-wrap: wrap; }
.bvt-cfiles code { font-size: 11px; color: var(--au-text-secondary); }

.bvt-mcomp {
  padding: 8px 12px;
  border-radius: 12px;
  border: 1px solid var(--au-control-border);
  background: var(--au-surface);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--au-text-tertiary);
}
.bvt-mpill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 99px;
  background: var(--au-surface-muted);
  color: var(--au-text);
  font-size: 10.5px;
  font-weight: 600;
}

.bvt-drawer {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--au-surface);
}
.bvt-tabbar {
  flex: none;
  height: 38px;
  padding: 0 12px;
  border-bottom: 1px solid var(--au-line);
  background: var(--au-sidebar-bg, var(--au-surface-inset));
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
}
.bvt-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  background: var(--au-surface);
  border: 1px solid var(--au-line);
  color: var(--au-text);
}
.bvt-cwd { margin-left: auto; font-size: 11px; color: var(--au-text-tertiary); }
.bvt-qcmds { display: inline-flex; gap: 4px; }

.bvt-scroll { flex: 1; min-height: 0; }
.bvt-screen {
  padding: 12px 16px;
  font-family: var(--au-font-mono);
  font-size: 12px;
  line-height: 1.72;
  color: var(--au-text);
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.bvt-screen .pr { color: var(--au-accent); margin-right: 5px; font-weight: 700; }
.bvt-screen .ok { color: #16a34a; }
.bvt-screen .err { color: #dc2626; }
.bvt-screen .dim { color: var(--au-text-tertiary); }
.bvt-screen .sp { height: 6px; }

.bvt-form {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  border-top: 1px solid var(--au-line);
  font-family: var(--au-font-mono);
  font-size: 12px;
}
.bvt-prompt { color: #2563eb; font-weight: 700; white-space: nowrap; }
.bvt-prompt b { color: var(--au-accent); }
.bvt-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--au-text);
  font: inherit;
}
.bvt-input::placeholder { color: var(--au-text-tertiary); opacity: 0.7; }

@media (max-width: 720px) {
  .bvt-cwd, .bvt-mpill { display: none; }
}
</style>
