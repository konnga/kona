<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { BScrollArea, BTextField } from '@buddy-ui/vue'
import { Check, ChevronDown, Download, Plus, RefreshCw, Server, SlidersHorizontal, Wifi } from '@lucide/vue'
import type { Locale } from '../../i18n/content'
import type { BrandKey } from '../../data/brands'
import BrandSvg from './BrandSvg.vue'

const props = defineProps<{
  lang: Locale
  demoStep?: number
}>()

interface Preset {
  id: string
  label: string
  brand?: BrandKey
  name: string
  proto: string
  protoShort: string
  url: string
  key: string
  website: string
  note: string
  targets: ('claude' | 'deepseek')[]
}

const PRESETS: Preset[] = [
  { id: 'custom', label: 'Custom', name: '', proto: 'Anthropic Messages (Claude / DSH)', protoShort: 'Anthropic Messages', url: 'https://api.anthropic.com', key: 'sk-ant-api03-kona-demo-9f2a', website: '', note: '', targets: ['claude'] },
  { id: 'anthropic', label: 'Anthropic', brand: 'anthropic', name: 'Anthropic', proto: 'Anthropic Messages (Claude / DSH)', protoShort: 'Anthropic Messages', url: 'https://api.anthropic.com', key: 'sk-ant-api03-kona-demo-9f2a', website: 'https://console.anthropic.com', note: 'Primary dev channel', targets: ['claude'] },
  { id: 'openai', label: 'OpenAI', brand: 'codex', name: 'OpenAI Team', proto: 'OpenAI Responses (Codex / Pi)', protoShort: 'OpenAI Responses', url: 'https://api.openai.com/v1', key: 'sk-proj-kona-demo-4c1e', website: 'https://platform.openai.com', note: '', targets: ['claude'] },
  { id: 'deepseek', label: 'DeepSeek', brand: 'deepseek', name: 'DeepSeek Official', proto: 'Anthropic Messages (Claude / DSH)', protoShort: 'Anthropic Messages', url: 'https://api.deepseek.com/anthropic', key: 'sk-ds-kona-demo-8a0d', website: 'https://platform.deepseek.com', note: '', targets: ['claude', 'deepseek'] },
  { id: 'zhipu', label: 'Zhipu GLM', brand: 'zhipu', name: 'Zhipu Coding Plan', proto: 'Anthropic Messages (Claude / DSH)', protoShort: 'Anthropic Messages', url: 'https://open.bigmodel.cn/api/anthropic', key: 'sk-glm-kona-demo-3b7c', website: 'https://open.bigmodel.cn', note: '', targets: ['claude', 'deepseek'] },
  { id: 'kimi', label: 'Kimi (Moonshot)', brand: 'kimi', name: 'Kimi Coding', proto: 'Anthropic Messages (Claude / DSH)', protoShort: 'Anthropic Messages', url: 'https://api.moonshot.cn/anthropic', key: 'sk-kimi-kona-demo-6e91', website: 'https://platform.moonshot.cn', note: '', targets: ['claude', 'deepseek'] },
  { id: 'minimax', label: 'MiniMax', brand: 'minimax', name: 'MiniMax Relay', proto: 'Anthropic Messages (Claude / DSH)', protoShort: 'Anthropic Messages', url: 'https://api.minimaxi.com/anthropic', key: 'sk-mm-kona-demo-7c21', website: 'https://platform.minimaxi.com', note: '', targets: ['claude'] },
  { id: 'openrouter', label: 'OpenRouter', brand: 'openrouter', name: 'OpenRouter', proto: 'OpenAI & Anthropic Compatible', protoShort: 'OpenRouter', url: 'https://openrouter.ai/api/v1', key: 'sk-or-kona-demo-5b19', website: 'https://openrouter.ai', note: '', targets: ['claude', 'deepseek'] },
  { id: 'ollama', label: 'Ollama (Local)', brand: 'ollama', name: 'Ollama Local', proto: 'OpenAI Local Runtime', protoShort: 'Ollama Local', url: 'http://127.0.0.1:11434/v1', key: 'ollama-local-no-key', website: 'http://127.0.0.1:11434', note: '', targets: ['deepseek'] },
]

const activeId = ref('custom')
const form = reactive({
  name: PRESETS[0]!.name,
  proto: PRESETS[0]!.proto,
  protoShort: PRESETS[0]!.protoShort,
  url: PRESETS[0]!.url,
  key: PRESETS[0]!.key,
  website: '',
  note: '',
})
const wires = reactive<Record<'claude' | 'deepseek', boolean>>({
  claude: true,
  deepseek: false,
})
const pingOk = ref(false)

function pickPreset(p: Preset) {
  activeId.value = p.id
  form.name = p.name
  form.proto = p.proto
  form.protoShort = p.protoShort
  form.url = p.url
  form.key = p.key
  form.website = p.website
  form.note = p.note
  wires.claude = p.targets.includes('claude')
  wires.deepseek = p.targets.includes('deepseek')
}

watch(
  () => props.demoStep ?? 0,
  (step) => {
    if (step === 0) {
      pickPreset(PRESETS[0]!)
      pingOk.value = false
    } else if (step === 1) {
      pickPreset(PRESETS[1]!)
      pingOk.value = false
    } else {
      pickPreset(PRESETS[3]!)
      pingOk.value = true
    }
  },
  { immediate: true },
)
</script>

<template>
  <BScrollArea class="bvp-scroll" label="Model providers">
    <div class="bvp">
      <!-- Page header matching providers-light.webp 1:1 -->
      <div class="bvp-head">
        <h3>Model Providers</h3>
        <div class="bvp-actions">
          <span class="bvp-ghost-btn"><Download :size="14" /> Import cc-switch</span>
          <span class="bvp-muted-btn"><Plus :size="14" /> Add provider</span>
        </div>
      </div>

      <!-- Sub-heading OUTSIDE the form card (exact match to providers-light.webp) -->
      <div class="bvp-subhead">
        <strong>New Model Provider</strong>
        <div class="bvp-sub-actions">
          <span class="bvp-ghost-btn" :class="{ ok: pingOk }">
            <Check v-if="pingOk" :size="13" />
            <Wifi v-else :size="13" />
            <span>{{ pingOk ? 'Connected 42ms' : 'Test connection' }}</span>
          </span>
          <span class="bvp-muted-btn">Save</span>
        </div>
      </div>

      <!-- 9 Rounded Pill Preset Chips OUTSIDE the form card (exact match to providers-light.webp) -->
      <div class="bvp-chips">
        <span
          v-for="p in PRESETS"
          :key="p.id"
          class="bvp-chip-btn"
          :class="{ active: activeId === p.id }"
        >
          <SlidersHorizontal v-if="p.id === 'custom'" :size="13" />
          <BrandSvg v-else-if="p.brand" :brand="p.brand" :size="14" />
          <span>{{ p.label }}</span>
        </span>
      </div>

      <!-- Clean Form Card matching providers-light.webp -->
      <div class="bvp-card">
        <div class="bvp-row2">
          <BTextField
            v-model="form.name"
            label="Provider name"
            placeholder="e.g. DeepSeek / Internal Relay / Gateway"
          />
          <div class="bvp-select-field">
            <label>Protocol</label>
            <div class="bvp-select-box">
              <span>{{ form.proto }}</span>
              <ChevronDown :size="13" />
            </div>
          </div>
        </div>

        <BTextField v-model="form.url" label="Base URL" />
        <BTextField v-model="form.key" label="API Key" type="password" revealable />

        <div class="bvp-row2">
          <BTextField
            v-model="form.website"
            label="Console / Website (optional)"
            placeholder="https://..."
          />
          <BTextField
            v-model="form.note"
            label="Notes (optional)"
            placeholder="Purpose, billing, or rate-limit note"
          />
        </div>
      </div>

      <!-- Signature Kona Applied-Agent Bezier Canvas (exact match to providers-light.webp) -->
      <div class="bvp-graph-sec">
        <div class="bvp-ghead">
          <strong>Applied to Agents</strong>
          <span class="bvp-proto-tag">{{ form.protoShort }}</span>
        </div>

        <div class="bvp-canvas">
          <div class="bvp-src">
            <span class="bvp-slbl"><Server :size="12" /> Current Provider</span>
            <strong>{{ form.name || 'Anthropic' }}</strong>
            <span class="bvp-port out" />
          </div>

          <svg class="bvp-wires" viewBox="0 0 120 104" preserveAspectRatio="none" aria-hidden="true">
            <path class="wire" :class="{ active: wires.claude }" d="M 0 52 C 56 52, 62 24, 120 24" />
            <path class="wire" :class="{ active: wires.deepseek }" d="M 0 52 C 56 52, 62 80, 120 80" />
          </svg>

          <div class="bvp-targets">
            <div class="bvp-target" :class="{ active: wires.claude }">
              <span class="bvp-port in" />
              <BrandSvg brand="claude" :size="16" />
              <strong>Claude Code</strong>
            </div>
            <div class="bvp-target" :class="{ active: wires.deepseek }">
              <span class="bvp-port in" />
              <BrandSvg brand="deepseek" :size="16" />
              <strong>DeepSeek Harness</strong>
            </div>
          </div>
        </div>
      </div>

      <!-- Model List footer preview matching providers-light.webp -->
      <div class="bvp-models-sec">
        <div class="bvp-ghead">
          <strong>Model List</strong>
          <span class="bvp-fetch"><RefreshCw :size="12" /> Fetch models from API</span>
        </div>
        <div class="bvp-model-card">
          <span class="bvp-minput">claude-sonnet-4-5</span>
          <span class="bvp-minput muted">Display name (optional)</span>
          <span class="bvp-muted-btn"><Plus :size="13" /> Add model</span>
        </div>
      </div>
    </div>
  </BScrollArea>
</template>

<style scoped>
.bvp-scroll { flex: 1; min-height: 0; background: var(--au-bg); }
.bvp { padding: 28px 36px 24px; display: flex; flex-direction: column; gap: 14px; max-width: 860px; margin: 0 auto; width: 100%; }

.bvp-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; }
.bvp-head h3 { margin: 0; font-size: 24px; font-weight: 600; letter-spacing: -0.02em; color: var(--au-text); }
.bvp-actions, .bvp-sub-actions { display: inline-flex; align-items: center; gap: 10px; }

.bvp-ghost-btn {
  display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 10px;
  border-radius: 8px; font-size: 13px; color: var(--au-text-secondary);
}
.bvp-ghost-btn.ok { color: #15803d; font-weight: 550; }
.bvp-muted-btn {
  display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 13px;
  border-radius: 9px; border: 1px solid var(--au-line); background: var(--au-surface-muted);
  font-size: 13px; font-weight: 500; color: var(--au-text-secondary);
}

.bvp-subhead { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.bvp-subhead strong { font-size: 15px; font-weight: 600; color: var(--au-text); }

.bvp-chips { display: flex; flex-wrap: wrap; gap: 7px; }
.bvp-chip-btn {
  display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 13px;
  border-radius: 999px; border: 1px solid var(--au-line); background: var(--au-surface-raised);
  font-size: 12.5px; font-weight: 500; color: var(--au-text);
}
.bvp-chip-btn.active {
  background: var(--au-accent-subtle);
  border-color: var(--au-accent);
  color: var(--au-accent-text);
  font-weight: 580;
}

.bvp-card {
  padding: 18px 20px;
  border-radius: 14px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-raised);
  display: grid;
  gap: 13px;
}
.bvp-row2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }

.bvp-select-field { display: grid; gap: 6px; }
.bvp-select-field label { font-size: 12.5px; font-weight: 500; color: var(--au-text); }
.bvp-select-box {
  height: 36px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--au-control-border);
  background: var(--au-surface); display: flex; align-items: center; justify-content: space-between;
  font-size: 13px; color: var(--au-text);
}

.bvp-graph-sec, .bvp-models-sec { display: grid; gap: 8px; }
.bvp-ghead { display: flex; align-items: center; justify-content: space-between; font-size: 13px; color: var(--au-text); }
.bvp-ghead strong { font-weight: 560; }
.bvp-proto-tag { font-size: 12px; color: var(--au-text-tertiary); }
.bvp-fetch { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--au-text-secondary); }

.bvp-canvas {
  padding: 20px 26px;
  border-radius: 14px;
  border: 1px solid var(--au-line);
  background:
    radial-gradient(circle, var(--au-control-border) 1px, transparent 1px) 0 0 / 16px 16px,
    var(--au-surface-raised);
  display: grid;
  grid-template-columns: 206px 96px minmax(0, 1fr);
  align-items: center;
}

.bvp-src {
  position: relative;
  padding: 15px 16px;
  border-radius: 12px;
  background: var(--au-surface);
  border: 1.5px solid var(--au-accent-border);
  display: grid;
  gap: 4px;
}
.bvp-slbl { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 550; color: var(--au-text); }
.bvp-src strong { font-size: 12px; font-weight: 450; color: var(--au-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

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

.bvp-wires { width: 100%; height: 104px; overflow: visible; }
.wire { fill: none; stroke: var(--au-line); stroke-width: 1.5; transition: stroke 200ms ease, stroke-width 200ms ease; }
.wire.active { stroke: var(--au-accent); stroke-width: 2; }

.bvp-targets { display: grid; gap: 10px; }
.bvp-target {
  position: relative;
  height: 44px;
  padding: 0 14px;
  border-radius: 11px;
  border: 1px solid var(--au-line);
  background: var(--au-surface);
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 13.5px;
  color: var(--au-text-secondary);
}
.bvp-target.active {
  background: color-mix(in srgb, var(--au-accent-subtle) 55%, var(--au-surface));
  border-color: var(--au-accent-border);
  color: var(--au-text);
}
.bvp-target.active .bvp-port.in { background: var(--au-accent); box-shadow: 0 0 0 3px var(--au-accent-subtle); }

.bvp-model-card {
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-raised);
  display: grid;
  grid-template-columns: 1.3fr 1fr auto;
  gap: 10px;
  align-items: center;
}
.bvp-minput {
  height: 32px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--au-line);
  background: var(--au-surface); display: flex; align-items: center; font-size: 12.5px;
  font-family: var(--au-font-mono); color: var(--au-text);
}
.bvp-minput.muted { font-family: var(--au-font); color: var(--au-text-tertiary); }

@media (max-width: 760px) {
  .bvp { padding: 16px; }
  .bvp-row2, .bvp-model-card { grid-template-columns: minmax(0, 1fr); }
  .bvp-canvas { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .bvp-wires, .bvp-port { display: none; }
}
</style>
