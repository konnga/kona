<script setup lang="ts">
import { reactive, ref } from 'vue'
import { BButton, BChip, BGroupBox, BScrollArea, BTextField } from '@buddy-ui/vue'
import { Check, Download, ShieldCheck, Wifi } from '@lucide/vue'
import type { Locale } from '../../i18n/content'
import type { BrandKey } from '../../data/brands'
import BrandSvg from './BrandSvg.vue'

const props = defineProps<{
  lang: Locale
}>()

const zh = props.lang === 'zh'

interface Preset {
  id: string
  label: string
  brand: BrandKey
  name: string
  proto: string
  url: string
  key: string
  targets: ('claude' | 'deepseek' | 'codex')[]
}

const PRESETS: Preset[] = [
  { id: 'anthropic', label: 'Anthropic', brand: 'claude', name: 'Anthropic Relay', proto: 'Anthropic Messages (Claude / DSH)', url: 'https://relay.internal/v1', key: 'sk-ant-api03-kona-demo-9f2a', targets: ['claude', 'deepseek'] },
  { id: 'openai', label: 'OpenAI', brand: 'codex', name: 'OpenAI Team', proto: 'OpenAI Responses (Codex / Pi)', url: 'https://api.openai.com/v1', key: 'sk-proj-kona-demo-4c1e', targets: ['codex'] },
  { id: 'deepseek', label: 'DeepSeek', brand: 'deepseek', name: 'DeepSeek Official', proto: 'Anthropic & OpenAI Compatible', url: 'https://api.deepseek.com/v1', key: 'sk-ds-kona-demo-8a0d', targets: ['deepseek', 'claude'] },
  { id: 'zhipu', label: zh ? '智谱 GLM' : 'Zhipu GLM', brand: 'zcode', name: 'Zhipu Coding Plan', proto: 'Anthropic Compatible', url: 'https://open.bigmodel.cn/api/anthropic', key: 'sk-glm-kona-demo-3b7c', targets: ['claude', 'deepseek'] },
  { id: 'kimi', label: 'Kimi', brand: 'kimi', name: 'Kimi Coding', proto: 'Anthropic Compatible', url: 'https://api.moonshot.cn/anthropic', key: 'sk-kimi-kona-demo-6e91', targets: ['claude', 'deepseek'] },
  { id: 'ollama', label: zh ? 'Ollama (本地)' : 'Ollama (Local)', brand: 'pi', name: 'Local Ollama', proto: 'OpenAI Local Runtime', url: 'http://127.0.0.1:11434/v1', key: 'ollama-local-no-key', targets: ['codex'] },
]

const activeId = ref('anthropic')
const form = reactive({
  name: PRESETS[0]!.name,
  proto: PRESETS[0]!.proto,
  url: PRESETS[0]!.url,
  key: PRESETS[0]!.key,
})
const wires = reactive<Record<'claude' | 'deepseek' | 'codex', boolean>>({
  claude: true,
  deepseek: true,
  codex: false,
})
const imported = ref(false)
const pinging = ref(false)
const pingOk = ref(false)

function pickPreset(p: Preset) {
  activeId.value = p.id
  form.name = p.name
  form.proto = p.proto
  form.url = p.url
  form.key = p.key
  wires.claude = p.targets.includes('claude')
  wires.deepseek = p.targets.includes('deepseek')
  wires.codex = p.targets.includes('codex')
  pingOk.value = false
}

function testConnection() {
  if (pinging.value) return
  pinging.value = true
  pingOk.value = false
  setTimeout(() => {
    pinging.value = false
    pingOk.value = true
  }, 420)
}
</script>

<template>
  <BScrollArea class="bvp-scroll" :label="zh ? '模型供应商设置' : 'Model providers'">
    <div class="bvp">
      <div class="bvp-head">
        <h3>{{ zh ? '模型供应商' : 'Model Providers' }}</h3>
        <div class="bvp-actions">
          <BButton variant="secondary" size="sm" @click="imported = true">
            <Check v-if="imported" :size="12" />
            <Download v-else :size="12" />
            <span>{{ imported ? 'cc-switch (read-only)' : (zh ? '导入 cc-switch' : 'Import cc-switch') }}</span>
          </BButton>
          <BButton :variant="pingOk ? 'primary' : 'secondary'" size="sm" :loading="pinging" data-buddy-ping @click="testConnection">
            <Check v-if="pingOk" :size="12" />
            <Wifi v-else-if="!pinging" :size="12" />
            <span>{{ pingOk ? (zh ? '连通 42ms' : 'Connected 42ms') : (zh ? '测试连接' : 'Test connection') }}</span>
          </BButton>
        </div>
      </div>

      <!-- Selectable Buddy UI Brand Chips -->
      <div class="bvp-chips">
        <button
          v-for="p in PRESETS"
          :key="p.id"
          type="button"
          class="bvp-chip-btn"
          :class="{ active: activeId === p.id }"
          @click="pickPreset(p)"
        >
          <BrandSvg :brand="p.brand" :size="13" />
          <span>{{ p.label }}</span>
        </button>
      </div>

      <!-- Real Buddy UI BGroupBox + Editable BTextField (with revealable API Key!) -->
      <BGroupBox>
        <div class="bvp-grid">
          <BTextField v-model="form.name" :label="zh ? '供应商名称' : 'Provider name'" />
          <BTextField v-model="form.proto" :label="zh ? '接口协议' : 'Protocol'" />
          <BTextField v-model="form.url" :label="zh ? '服务地址 (Base URL)' : 'Base URL'" />
          <BTextField v-model="form.key" label="API Key" type="password" revealable />
        </div>
      </BGroupBox>

      <!-- Signature Kona Interactive SVG Bezier Node-Wiring Graph -->
      <div class="bvp-graph-sec">
        <div class="bvp-ghead">
          <strong>{{ zh ? '应用于哪些 Agent' : 'Routed Agents' }}</strong>
          <BChip :label="zh ? '~/.claude · ~/.codex 只读锁定' : '~/.claude · ~/.codex read-only'" tone="success" class="bvp-lock" />
        </div>

        <div class="bvp-canvas">
          <div class="bvp-src">
            <span class="bvp-slbl">{{ zh ? '当前供应商' : 'Active Provider' }}</span>
            <strong>{{ form.name || 'Custom Provider' }}</strong>
            <span class="bvp-port out" />
          </div>

          <svg class="bvp-wires" viewBox="0 0 120 124" preserveAspectRatio="none" aria-hidden="true">
            <path class="wire" :class="{ active: wires.claude }" d="M 0 62 C 56 62, 62 18, 120 18" />
            <path class="wire" :class="{ active: wires.deepseek }" d="M 0 62 C 56 62, 62 62, 120 62" />
            <path class="wire" :class="{ active: wires.codex }" d="M 0 62 C 56 62, 62 106, 120 106" />
          </svg>

          <div class="bvp-targets">
            <button type="button" class="bvp-target" :class="{ active: wires.claude }" @click="wires.claude = !wires.claude">
              <span class="bvp-port in" />
              <BrandSvg brand="claude" :size="15" />
              <strong>Claude Code</strong>
            </button>
            <button type="button" class="bvp-target" :class="{ active: wires.deepseek }" @click="wires.deepseek = !wires.deepseek">
              <span class="bvp-port in" />
              <BrandSvg brand="deepseek" :size="15" />
              <strong>DeepSeek Harness</strong>
            </button>
            <button type="button" class="bvp-target" :class="{ active: wires.codex }" data-buddy-wire-codex @click="wires.codex = !wires.codex">
              <span class="bvp-port in" />
              <BrandSvg brand="codex" :size="15" />
              <strong>Codex CLI</strong>
            </button>
          </div>
        </div>
      </div>
    </div>
  </BScrollArea>
</template>

<style scoped>
.bvp-scroll { flex: 1; min-height: 0; background: var(--au-bg); }
.bvp { padding: 18px 24px; display: flex; flex-direction: column; gap: 12px; }

.bvp-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.bvp-head h3 { margin: 0; font-size: 20px; font-weight: 760; letter-spacing: -0.02em; color: var(--au-text); }
.bvp-actions { display: inline-flex; align-items: center; gap: 6px; }

.bvp-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.bvp-chip-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  border-radius: 9px;
  border: 1px solid var(--au-control-border);
  background: var(--au-control-surface);
  font-size: 12px;
  font-weight: 550;
  color: var(--au-text-secondary);
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}
.bvp-chip-btn:hover { color: var(--au-text); border-color: var(--au-control-hover-border); }
.bvp-chip-btn.active {
  background: var(--au-accent-subtle);
  border-color: var(--au-accent);
  color: var(--au-accent-text);
  font-weight: 620;
}

.bvp-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
}

.bvp-graph-sec { display: grid; gap: 8px; }
.bvp-ghead { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--au-text); }
.bvp-lock { transform: scale(0.86); transform-origin: right center; }

.bvp-canvas {
  padding: 16px 20px;
  border-radius: 13px;
  border: 1px solid var(--au-line);
  background:
    radial-gradient(circle, var(--au-control-border) 1px, transparent 1px) 0 0 / 16px 16px,
    var(--au-surface);
  display: grid;
  grid-template-columns: 185px 104px minmax(0, 1fr);
  align-items: center;
}

.bvp-src {
  position: relative;
  padding: 13px 15px;
  border-radius: 11px;
  background: var(--au-surface-raised);
  border: 1.5px solid var(--au-accent-border);
  box-shadow: var(--au-shadow-card);
  display: grid;
  gap: 4px;
}
.bvp-slbl { font-size: 10.5px; color: var(--au-text-tertiary); }
.bvp-src strong { font-size: 13px; color: var(--au-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.bvp-port {
  position: absolute;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  top: 50%;
  transform: translateY(-50%);
  background: var(--au-control-border);
}
.bvp-port.out { right: -4.5px; background: var(--au-accent); box-shadow: 0 0 0 3px var(--au-accent-subtle); }
.bvp-port.in { left: -4.5px; }

.bvp-wires { width: 100%; height: 124px; overflow: visible; }
.wire {
  fill: none;
  stroke: var(--au-control-border);
  stroke-width: 1.6;
  transition: stroke 200ms ease, stroke-width 200ms ease;
}
.wire.active { stroke: var(--au-accent); stroke-width: 2.2; }

.bvp-targets { display: grid; gap: 8px; }
.bvp-target {
  position: relative;
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-raised);
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--au-text-secondary);
  text-align: left;
  cursor: pointer;
  transition: border-color 150ms ease, background-color 150ms ease, color 150ms ease;
}
.bvp-target:hover { border-color: var(--au-control-hover-border); color: var(--au-text); }
.bvp-target.active {
  background: var(--au-accent-subtle);
  border-color: var(--au-accent-border);
  color: var(--au-text);
}
.bvp-target.active .bvp-port.in { background: var(--au-accent); box-shadow: 0 0 0 3px var(--au-accent-subtle); }

@media (max-width: 720px) {
  .bvp { padding: 16px; }
  .bvp-grid { grid-template-columns: minmax(0, 1fr); }
  .bvp-canvas { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .bvp-wires, .bvp-port { display: none; }
}
</style>
