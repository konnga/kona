<script setup lang="ts">
import { computed } from 'vue'
import { Bot } from '@lucide/vue'
import type { AgentId } from '../../../shared/protocol'
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg?url'
import openai from '@lobehub/icons-static-svg/icons/openai.svg?url'
import antigravity from '@lobehub/icons-static-svg/icons/antigravity-color.svg?url'
import doubao from '@lobehub/icons-static-svg/icons/doubao-color.svg?url'
import pi from '@lobehub/icons-static-svg/icons/pi.svg?url'
import workbuddy from '@lobehub/icons-static-svg/icons/workbuddy-color.svg?url'
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg?url'
import zai from '@lobehub/icons-static-svg/icons/zai.svg?url'

const props = defineProps<{ agent: AgentId }>()
// Use bundled brand assets; agents without a matching mark retain a neutral Lucide icon.
const brands: Partial<Record<AgentId, string>> = { claude, antigravity, doubao, workbuddy, 'workbuddy-ai': workbuddy, dsh: deepseek }
const source = computed(() => brands[props.agent])
// Codex uses the ChatGPT mark; ZCode uses the Z.ai mark. Monochrome assets retain contrast in both themes.
const monochromeBrands: Partial<Record<AgentId, string>> = { codex: openai, chatgpt: openai, pi, zcode: zai }
const monochromeSource = computed(() => monochromeBrands[props.agent])
const iconStyle = computed(() => ({ maskImage: `url("${monochromeSource.value}")` }))
</script>
<template>
  <img v-if="source" class="agent-icon" :data-agent-icon="agent" :src="source" alt="" aria-hidden="true" draggable="false" />
  <span v-else-if="monochromeSource" class="agent-icon agent-icon-monochrome" :data-agent-icon="agent" :style="iconStyle" aria-hidden="true" />
  <Bot v-else class="agent-icon-fallback" :data-agent-icon="agent" aria-hidden="true" />
</template>
<style>
.agent-icon, .agent-icon-fallback { display: inline-block; width: var(--au-icon-size, 18px); height: var(--au-icon-size, 18px); flex: none; vertical-align: middle; }
.agent-icon { object-fit: contain; }
.agent-icon-monochrome { background: currentColor; mask-position: center; mask-size: contain; mask-repeat: no-repeat; }
</style>
