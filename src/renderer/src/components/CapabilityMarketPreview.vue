<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref, watch } from 'vue'
import { BButton, BSelectButton, BSpinner, BScrollArea } from '@buddy-ui/vue'
import { ChevronLeft } from '@lucide/vue'
import type {
  McpMarketCandidate,
  SkillMarketBundle,
  SkillMarketChoice,
  SkillMarketInspection,
} from '../../../shared/capability-market'
import { previewSkillFile } from '../capability-discovery'

const props = defineProps<{
  kind: 'skill' | 'mcp'
  title: string
  source: string
  description: string
  busy: boolean
  error: string
  inspection: SkillMarketInspection | null
  candidates: McpMarketCandidate[]
  canInstall: boolean
}>()
const emit = defineEmits<{
  back: []
  retry: []
  variant: [SkillMarketChoice]
  skill: [SkillMarketBundle]
  mcp: [McpMarketCandidate]
}>()
const variant = ref('0'),
  file = ref('body')
watch([() => props.inspection, () => props.candidates], () => {
  variant.value = '0'
  file.value = 'body'
})
watch(variant, () => {
  file.value = 'body'
})
const options = computed(() =>
  props.kind === 'skill'
    ? (props.inspection?.variants ?? []).map((item) => ({ value: item.path, label: item.label }))
    : props.candidates.map((item, i) => ({ value: String(i), label: item.label || item.input.name })),
)
const bundle = computed(() => props.inspection?.bundle)
const selection = computed({
  get: () => (props.kind === 'skill' ? (props.inspection?.selected ?? '') : variant.value),
  set: (value: string) => {
    if (props.kind === 'mcp') variant.value = value
    else if (props.inspection && props.inspection.selected !== value)
      emit('variant', { path: value, revision: props.inspection.revision })
  },
})
const candidate = computed(() => props.candidates[Number(variant.value)])
const fileOptions = computed(() => [
  { value: 'body', label: 'SKILL.md' },
  ...(bundle.value?.files ?? []).map((f, i) => ({ value: String(i), label: f.path })),
])
const preview = computed(() => (bundle.value ? previewSkillFile(bundle.value, file.value) : null))
</script>
<template>
  <section class="market-preview" :aria-label="t('导入预览')">
    <div class="cap-actions">
      <BButton variant="ghost" size="sm" @click="emit('back')"
        ><ChevronLeft aria-hidden="true" />{{ t('返回结果') }}</BButton
      >
      <BButton
        v-if="bundle || candidate"
        variant="primary"
        size="sm"
        :disabled="busy || !!error || !canInstall"
        @click="bundle ? emit('skill', bundle) : candidate && emit('mcp', candidate)"
        >{{ t('安装') }}</BButton
      >
    </div>
    <header>
      <small>{{ source }}</small>
      <h3>{{ title }}</h3>
      <p v-if="description">{{ description }}</p>
    </header>
    <BSpinner v-if="busy" :label="t('正在读取预览')" />
    <div v-else-if="error" role="alert" class="capability-error">
      {{ error }} <BButton size="sm" @click="emit('retry')">{{ t('重试') }}</BButton>
    </div>
    <p v-else-if="!options.length" role="status">
      {{ t('没有可导入的') }}{{ kind === 'skill' ? ' Skill' : t('启动配置') }}。
    </p>
    <template v-else>
      <BSelectButton
        v-if="options.length > 1"
        v-model="selection"
        :label="kind === 'skill' ? t('选择 Skill') : t('选择启动配置')"
        :options="options"
      />
      <p v-if="inspection?.issue" role="alert" class="capability-error">{{ inspection.issue }}</p>
      <template v-if="bundle && preview">
        <BSelectButton v-if="fileOptions.length > 1" v-model="file" :label="t('预览文件')" :options="fileOptions" />
        <div>
          <small>{{ preview.path }}</small>
          <BScrollArea v-if="preview.text !== null" :label="preview.path" class="capability-body">
            <pre>{{ preview.text || t('（空文件）') }}</pre>
          </BScrollArea>
          <p v-if="preview.note">{{ preview.note }}</p>
        </div>
      </template>
      <dl v-else-if="candidate">
        <dt>{{ t('名称') }}</dt>
        <dd>{{ candidate.input.name }}</dd>
        <dt>{{ t('连接方式') }}</dt>
        <dd>{{ candidate.input.transport }}</dd>
        <template v-if="candidate.input.transport === 'stdio'"
          ><dt>{{ t('命令') }}</dt>
          <dd>
            <code>{{ candidate.input.command }}</code>
          </dd>
          <template v-if="candidate.input.args.length"
            ><dt>{{ t('参数') }}</dt>
            <dd>
              <pre>{{ candidate.input.args.join('\n') }}</pre>
            </dd></template
          >
          <template v-if="candidate.input.cwd"
            ><dt>{{ t('工作目录') }}</dt>
            <dd>{{ candidate.input.cwd }}</dd></template
          ></template
        >
        <template v-else
          ><dt>{{ t('服务地址') }}</dt>
          <dd>
            <code>{{ candidate.input.url }}</code>
          </dd></template
        >
        <template v-if="candidate.requiredSecrets.length"
          ><dt>{{ t('需要的变量') }}</dt>
          <dd>{{ candidate.requiredSecrets.join('、') }}</dd></template
        >
        <template v-if="Object.keys(candidate.input.references).length"
          ><dt>{{ t('配置引用') }}</dt>
          <dd>
            <pre>{{
              Object.entries(candidate.input.references)
                .map(([k, v]) => k + '=' + v)
                .join('\n')
            }}</pre>
          </dd></template
        >
      </dl>
    </template>
  </section>
</template>
<style scoped>
.market-preview {
  display: grid;
  gap: 14px;
  min-width: 0;
}
h3,
p,
dl,
pre,
dd {
  margin: 0;
}
h3 {
  margin-block: 4px;
  font-size: 16px;
}
small,
dt {
  color: var(--au-text-secondary);
  font-size: 12px;
}
dl {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  align-items: baseline;
  gap: 8px 14px;
}
dd,
pre,
p {
  overflow-wrap: anywhere;
}
pre {
  white-space: pre-wrap;
}
</style>
