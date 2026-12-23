import { t } from './i18n'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { AgentId, AgentInfo, Project, Session } from '@kona/shared/protocol'
import { capabilityVersion, releaseInventory, scanInventory, type CapabilityKind, type Inventory } from './capability-inventory'

interface LibraryProps {
  open: boolean
  kind: CapabilityKind
  session: Session | null
  agents: AgentInfo[]
  projects: Project[]
}

export function useCapabilityLibrary(props: LibraryProps) {
  const agents = computed(() =>
    props.agents.filter((item) => item.supported && (item.installed || item.id === props.session?.agentId)),
  )
  const catalog = shallowRef<Inventory[]>([])
  const busy = ref(false)
  const complete = ref(false)
  const issues = ref<string[]>([])
  const groupCount = ref<number | null>(null)
  const instructionCount = ref<number | null>(null)
  const owner = Symbol('capability library')
  let controller: AbortController | null = null
  const key = computed(() => JSON.stringify([
    props.session?.id, props.session?.cwd, props.session?.archived,
    agents.value.map((item) => item.id), props.projects.map((item) => [item.id, item.path]),
  ]))

  function cancel() {
    controller?.abort()
    busy.value = false
  }

  async function load() {
    cancel()
    if (!props.open || !agents.value.length) return
    const run = new AbortController()
    controller = run
    busy.value = true
    complete.value = false
    issues.value = []
    const next: Inventory[] = []
    const session = props.session
    const requested = [...agents.value].sort((a, b) =>
      Number(b.id === session?.agentId) - Number(a.id === session?.agentId)
      || Number(b.installed) - Number(a.installed),
    )
    const projects = [...props.projects]
    const firstScan = !catalog.value.length
    void window.desktop!.skillGroups().then(({ groups }) => {
      if (!run.signal.aborted) groupCount.value = groups.length
    }).catch(() => { if (!run.signal.aborted) groupCount.value = null })
    void window.desktop?.scanInstructions?.().then(({ documents }) => {
      if (!run.signal.aborted) instructionCount.value = documents.length
    }).catch(() => { if (!run.signal.aborted) instructionCount.value = null })

    async function inspect(agentId: AgentId, name: string, project: Project | null, current?: Session) {
      try {
        const context = current ?? await window.desktop!.capabilityContext(agentId, project?.id ?? null)
        const data = await scanInventory(context, name, owner, run.signal, props.kind)
        if (run.signal.aborted) return
        next.push(data)
        if (firstScan) catalog.value = [...next]
      } catch (cause) {
        if (!run.signal.aborted) issues.value.push([name, project?.name,
          cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('读取失败'),
        ].filter(Boolean).join(' · '))
      }
    }

    try {
      if (session) {
        const agent = requested.find((item) => item.id === session.agentId)
        if (agent) await inspect(agent.id, agent.name, null, session)
      }
      // Global installations are immediately browsable while registered project directories are scanned.
      for (const project of [null, ...projects]) {
        for (const agent of requested) {
          if (run.signal.aborted) return
          await inspect(agent.id, agent.name, project)
        }
      }
      if (!run.signal.aborted) {
        catalog.value = next
        complete.value = !issues.value.length && !next.some((i) => i.report.truncated)
      }
    } finally {
      if (controller === run) busy.value = false
    }
  }

  watch([key, () => props.open, capabilityVersion], ([scope, open], previous) => {
    if (previous && scope !== previous[0]) catalog.value = []
    if (open) void load()
    else cancel()
  }, { immediate: true })
  onBeforeUnmount(() => { cancel(); releaseInventory(owner) })

  return { agents, catalog, busy, complete, issues, groupCount, instructionCount, load, cancel }
}
