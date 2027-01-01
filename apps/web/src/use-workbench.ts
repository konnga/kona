import { t } from './i18n'
import { agentCanStart } from '@kona/shared/agent-setup'
import { computed, onMounted, onUnmounted, reactive, ref, shallowReactive, shallowRef, watch } from 'vue'
import type { AgentId, Attachment, ExecutionMode, HistoryMode, PermissionAnswer, SessionDetail, Snapshot } from '@kona/shared/protocol'
import { SESSION_MODEL_AGENTS, type CodexModelSelection } from '@kona/shared/agent-models'
import { runtimeUpdateRequired, type RuntimeStatus } from '@kona/shared/runtime'
import { NativeTranscript, emptyNativeTranscript } from './native-transcript'
import { sessionStatusReadable } from './session-status-read'
import { NATIVE_HISTORY_AGENTS, type NativeReadInput } from '@kona/shared/native-history'
import type { PlanDraftReference, PlanFeedback } from './plan-feedback'
import type { ReviewDraftReference, ReviewFeedback } from './diff-review'
import { REVIEW_COMMENT_PREFIX, submittedReviewComment, type CodeReviewInput } from '@kona/shared/code-reviews'
import { SCRATCH_PROJECT_ID, isScratchProject } from '@kona/shared/workspace'
import { forgetAttachmentPreview, importComposerAttachments } from './composer-attachments'
import { clearSessionExecutionMode, getSessionExecutionMode, setSessionExecutionMode } from './session-execution-mode'

type DraftReference = ({ kind: 'plan' } & PlanDraftReference) | ({ kind: 'review' } & ReviewDraftReference)
type SubmittedDraft = { runId: string; text: string; files: Attachment[]; references: DraftReference[] }
export interface QueuedFollowUp { id: string; text: string; attachments: Attachment[]; executionMode: ExecutionMode; createdAt: number }

export function useWorkbench() {
  const snapshot = shallowRef<Snapshot>({ projects: [], sessions: [], agents: [] })
  const detail = shallowRef<SessionDetail | null>(null)
  const activeId = ref(''), projectId = ref(''), agentId = ref<AgentId>('claude'), model = ref('')
  const codexDrafts = reactive(new Map<string, CodexModelSelection>())
  const codexSelection = computed({
    get: () => codexDrafts.get(activeId.value) ?? null,
    set(selection: CodexModelSelection | null) {
      if (selection) codexDrafts.set(activeId.value, selection)
      else codexDrafts.delete(activeId.value)
      if (!activeId.value) model.value = selection?.model ?? ''
    },
  })
  let preserveSelectionOnAgentChange = false
  watch([agentId, projectId], () => {
    if (preserveSelectionOnAgentChange) {
      preserveSelectionOnAgentChange = false
      return
    }
    model.value = ''; codexDrafts.delete('')
  })
  watch(model, value => { if (!activeId.value && codexDrafts.get('')?.model !== value) codexDrafts.delete('') })
  function selectAgentModel(nextAgentId: AgentId, nextSelection: CodexModelSelection | null) {
    if (agentId.value !== nextAgentId) {
      preserveSelectionOnAgentChange = true
      agentId.value = nextAgentId
    }
    if (SESSION_MODEL_AGENTS.includes(nextAgentId)) {
      codexSelection.value = nextSelection
    } else {
      codexDrafts.delete('')
      model.value = nextSelection?.model ?? ''
    }
  }
  const error = ref(''), connected = ref(false), loading = ref(true), sending = ref(false)
  const connectionError = ref('')
  const runtime = ref<RuntimeStatus>({ state: 'disconnected', detail: '', canRestart: false })
  const transcript = shallowReactive(emptyNativeTranscript())
  const native = new NativeTranscript(transcript, { nativeHistory: input => api().nativeHistory(input) })
  const nativeWatching = ref(true), windowVisible = ref(true)
  const updateNativeWatching = () => native.setWatching(nativeWatching.value && sessionStatusReadable(connected.value, runtime.value.state) && windowVisible.value)
  watch([nativeWatching, connected, windowVisible, () => runtime.value.state], updateNativeWatching)
  let stopWindowVisibility: (() => void) | undefined, visibilityRevision = 0
  const catchUpNative = () => { updateNativeWatching(); native.catchUp() }
  watch([() => runtime.value.state, () => transcript.waitingForRuntime], ([state, waiting]) => { if (state === 'connected' && waiting) native.runtimeReady() })
  const DRAFTS_STORAGE_KEY = 'kona.sessionDrafts'
  function loadPersistedDrafts(): Record<string, string> {
    try {
      const raw = localStorage.getItem(DRAFTS_STORAGE_KEY)
      if (!raw) return {}
      const parsed = JSON.parse(raw) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
      const out: Record<string, string> = {}
      let count = 0
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string' && v.trim()) {
          out[k] = v.slice(0, 20000)
          if (++count >= 60) break
        }
      }
      return out
    } catch {
      return {}
    }
  }
  const drafts = reactive<Record<string, string>>(loadPersistedDrafts())
  let draftSaveTimer: ReturnType<typeof setTimeout> | undefined
  function persistDraftsSoon() {
    clearTimeout(draftSaveTimer)
    draftSaveTimer = setTimeout(() => {
      try {
        const clean: Record<string, string> = {}
        let count = 0
        for (const [k, v] of Object.entries(drafts)) {
          if (v.trim()) {
            clean[k] = v.slice(0, 20000)
            if (++count >= 60) break
          }
        }
        if (count) localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(clean))
        else localStorage.removeItem(DRAFTS_STORAGE_KEY)
      } catch {}
    }, 250)
  }
  const referencesBySession = reactive<Record<string, DraftReference[]>>({})
  const isolated = ref(localStorage.getItem('kona.defaults.isolated') === 'true'), attaching = ref(false)
  const historyMode = ref<HistoryMode>(localStorage.getItem('kona.defaults.historyMode') === 'local' ? 'local' : 'native')
  watch(isolated, value => savePreference('kona.defaults.isolated', String(value)))
  watch(historyMode, value => savePreference('kona.defaults.historyMode', value))
  const nativeHistoryAvailable = computed(() => NATIVE_HISTORY_AGENTS.includes(agentId.value))
  const probing = reactive<Record<string, boolean>>({})
  const detectingAgents = ref(false)
  const detectedAgentCount = ref<number | null>(null)
  const attachmentsBySession = reactive<Record<string, Attachment[]>>({})
  const queuedBySession = reactive<Record<string, QueuedFollowUp[]>>({})
  const userStoppedSessions = new Set<string>()
  const drainingSessions = reactive(new Set<string>())
  const immediateSendSessions = reactive(new Set<string>())
  const stoppingForImmediateSend = new Set<string>()
  const immediateSending = computed(() => Boolean(activeId.value && (immediateSendSessions.has(activeId.value) || drainingSessions.has(activeId.value))))
  const previousSessionStates = new Map<string, string>()
  let queueSeq = 1
  const pendingCodex = new Map<string, SubmittedDraft>()
  const unsent = reactive(new Map<string, SubmittedDraft>())
  const hasUnsent = computed(() => unsent.get(activeId.value)?.runId === detail.value?.items.at(-1)?.runId && unsent.has(activeId.value))
  function appendUnsent() {
    const id = activeId.value, sent = unsent.get(id)
    if (!sent || !hasUnsent.value) return
    const files = [...(attachmentsBySession[id] ?? []), ...sent.files]
    if (files.length > 10 || files.reduce((n, f) => n + f.size, 0) > 30 * 1024 * 1024) {
      error.value = t('请先移除部分附件，再追加未发消息。')
      return
    }
    if (sent.text) appendReferences(id, sent.text, sent.references)
    attachmentsBySession[id] = files
    unsent.delete(id)
  }
  function settleCodexDraft(result: SessionDetail) {
    const id = result.session.id, sent = pendingCodex.get(id)
    if (!sent) return
    const end = result.items.find(item => item.runId === sent.runId && item.presentation === 'turn-end')
    if (!end || result.items.at(-1)?.runId !== sent.runId) return
    pendingCodex.delete(id)
    if (!end.turn?.codexResumeBlock) return
    // The composer stays editable while starting. Never replace a newer edit.
    if (!drafts[id] && !attachmentsBySession[id]?.length) {
      setDraft(id, sent.text)
      attachmentsBySession[id] = sent.files
      referencesBySession[id] = sent.references
    } else unsent.set(id, sent)
  }
  function persistedExecutionMode(id: string): ExecutionMode | undefined {
    if (!id) return undefined
    if (detail.value?.session.id === id) return detail.value.session.executionMode
    return snapshot.value.sessions.find(item => item.id === id)?.executionMode
  }
  const attachments = computed(() => attachmentsBySession[activeId.value || 'new'] ?? [])
  const executionMode = computed<ExecutionMode>({
    get: () => getSessionExecutionMode(activeId.value || 'new', persistedExecutionMode(activeId.value)),
    set: (mode: ExecutionMode) => { setSessionExecutionMode(activeId.value || 'new', mode) },
  })
  const queuedMessages = computed<QueuedFollowUp[]>(() => activeId.value ? (queuedBySession[activeId.value] ?? []) : [])
  const draft = computed({ get: () => drafts[activeId.value || 'new'] ?? '', set: (text: string) => setDraft(activeId.value || 'new', text) })
  const references = computed(() => referencesBySession[activeId.value] ?? [])
  const planReferences = computed(() => references.value.filter(reference => reference.kind === 'plan'))
  const reviewReferences = computed(() => references.value.filter(reference => reference.kind === 'review'))
  function setDraft(id: string, text: string): void {
    if (text) drafts[id] = text
    else delete drafts[id]
    persistDraftsSoon()
    const entries = referencesBySession[id]
    if (!entries) return
    const message = `\n${text}\n`
    const remaining = entries.filter(reference => message.includes(`\n${reference.quote}\n`))
    if (!remaining.length) delete referencesBySession[id]
    else if (remaining.length !== entries.length) referencesBySession[id] = remaining
  }
  const session = computed(() => detail.value?.session ?? null)
  const takingOver = ref(false)
  const externalRunning = computed(() => !!detail.value?.nativeTurnControl || transcript.source === 'native' && (transcript.nativeActive || transcript.activity?.state === 'running'))
  const running = computed(() => session.value ? ['starting', 'running', 'awaiting', 'stopping'].includes(session.value.state) : false)
  const readyAgents = computed(() => snapshot.value.agents.filter(agentCanStart))
  let unsubscribe: (() => void) | undefined, timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false, again = false
  let refreshJob: Promise<void> | undefined
  let restoredSelection = false
  function savePreference(key: string, value: string) {
    try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key) } catch {}
  }
  function preference(key: string) { try { return localStorage.getItem(key) ?? '' } catch { return '' } }
  watch(activeId, id => savePreference('kona.lastSession', id))
  watch(projectId, id => {
    if (!restoredSelection) return
    savePreference('kona.lastProject', id || SCRATCH_PROJECT_ID)
  })
  watch(agentId, id => savePreference('kona.lastAgent', id))
  function selectedContext(value: SessionDetail) {
    projectId.value = isScratchProject(value.session.projectId) ? '' : value.session.projectId
    agentId.value = value.session.agentId
  }
  function api() { if (!window.desktop) throw new Error(t('请使用桌面应用连接本机 Agent。')); return window.desktop }
  async function attempt<T>(action: () => Promise<T>, clearError = true): Promise<T | undefined> {
    if (clearError) error.value = ''
    try { return await action() } catch (cause) {
      if (runtimeUpdateRequired(cause)) { runtime.value = await api().runtimeStatus(); return }
      error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(cause)
    }
  }
  function refresh(): Promise<void> {
    if (refreshJob) { again = true; return refreshJob }
    refreshJob = (async () => {
      do { again = false; await readSnapshot() } while (again && !disposed)
    })().finally(() => { refreshJob = undefined; loading.value = false })
    return refreshJob
  }
  async function readSnapshot(): Promise<void> {
      snapshot.value = await api().snapshot(); connected.value = true
      for (const [id, sent] of pendingCodex) {
        const run = snapshot.value.latestRuns?.find(run => run.sessionId === id)
        if (!run || run.id !== sent.runId || run.status === 'running') continue
        if (run.status !== 'failed') pendingCodex.delete(id)
      }
      runtime.value = await api().runtimeStatus()
      if (!restoredSelection) {
        restoredSelection = true
        const previous = snapshot.value.sessions.find(session => session.id === preference('kona.lastSession') && !session.archived)
        if (previous) {
          activeId.value = previous.id
          projectId.value = isScratchProject(previous.projectId) ? '' : previous.projectId
          agentId.value = previous.agentId
        } else {
          const savedProject = preference('kona.lastProject'), savedAgent = preference('kona.lastAgent')
          if (savedProject === SCRATCH_PROJECT_ID) {
            projectId.value = ''
          } else {
            projectId.value = snapshot.value.projects.find(project => project.id === savedProject)?.id ?? snapshot.value.projects[0]?.id ?? ''
          }
          if (snapshot.value.agents.some(agent => agent.supported && agent.id === savedAgent)) agentId.value = savedAgent as AgentId
          savePreference('kona.lastSession', '')
        }
      }
      if (projectId.value && !snapshot.value.projects.some(project => project.id === projectId.value)) {
        projectId.value = snapshot.value.projects[0]?.id ?? ''
      }
      if (!snapshot.value.agents.some(a => a.supported && a.id === agentId.value) && readyAgents.value[0]) agentId.value = readyAgents.value[0].id
      const id = activeId.value
      if (id) {
        if (!snapshot.value.sessions.some(session => session.id === id)) {
          activeId.value = ''; detail.value = null; void native.select(null)
        } else {
          const result = await api().session(id)
          settleCodexDraft(result)
          if (activeId.value === id) {
            const detached = detail.value?.nativeTurnControl && !result.nativeTurnControl
            detail.value = result
            if (transcript.sessionId !== id) void native.select(result)
            else native.update(result)
            if (detached) native.catchUp()
          }
        }
      }
  }
  async function synchronize(): Promise<void> {
    try { await refresh(); connectionError.value = '' }
    catch (cause) { connectionError.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('后台暂时无法连接。') }
  }
  async function select(id: string): Promise<void> {
    restoredSelection = true
    activeId.value = id; detail.value = null; void native.select(null)
    if (id) await attempt(async () => {
      const result = await api().session(id)
      settleCodexDraft(result)
      if (activeId.value === id) { detail.value = result; selectedContext(result); void native.select(result) }
    })
  }
  async function chooseProject() {
    const previousProject = projectId.value, previousSession = activeId.value
    const path = await api().chooseProject()
    if (!path) return
    const project = await api().addProject(path)
    if (projectId.value === previousProject && activeId.value === previousSession) projectId.value = project.id
    await refresh()
    return project
  }
  function addProject() { return attempt(chooseProject) }
  async function removeProject(id: string): Promise<boolean> {
    const ok = await attempt(async () => {
      const removedSessions = new Set(snapshot.value.sessions.filter(session => session.projectId === id).map(session => session.id))
      await api().removeProject(id)
      if (activeId.value && removedSessions.has(activeId.value)) {
        activeId.value = ''
        detail.value = null
        void native.select(null)
      }
      if (projectId.value === id) projectId.value = ''
      for (const sid of removedSessions) {
        delete drafts[sid]
        delete attachmentsBySession[sid]
        clearSessionExecutionMode(sid)
        codexDrafts.delete(sid)
        pendingCodex.delete(sid)
        unsent.delete(sid)
        userStoppedSessions.delete(sid)
        immediateSendSessions.delete(sid)
        stoppingForImmediateSend.delete(sid)
      }
      await refresh()
      return true
    })
    return ok === true
  }
  async function send(text: string): Promise<void> {
    if ((!text.trim() && !attachments.value.length) || sending.value || attaching.value || running.value || externalRunning.value) return
    sending.value = true
    let draftKey = activeId.value || 'new'
    let submittedDraft = drafts[draftKey] ?? ''
    const selectedAttachments = [...attachments.value]
    const selectedReferences = [...references.value]
    const resumingCodex = session.value?.agentId === 'codex' && !!session.value.nativeId
    const originalSelection = activeId.value
    const selectedModel = codexDrafts.get(originalSelection)
    const selectedMode = getSessionExecutionMode(originalSelection || 'new', persistedExecutionMode(originalSelection))
    const message = text.trim()
    const reviews: CodeReviewInput[] = []
    for (const reference of reviewReferences.value) {
      const offset = `\n${message}`.lastIndexOf(`\n${reference.quote}${REVIEW_COMMENT_PREFIX}`)
      if (offset < 0) continue
      const { id, path, side, start, end, code } = reference.note
      const review = { id, path, side, start, end, code, offset }
      if (submittedReviewComment(message, review)) reviews.push(review)
    }
    await attempt(async () => {
      let id = originalSelection
      if (!id) {
        const targetProjectId = projectId.value || SCRATCH_PROJECT_ID
        const scratch = isScratchProject(targetProjectId)
        const session = await api().createSession({
          projectId: targetProjectId,
          agentId: agentId.value,
          isolated: scratch ? false : isolated.value,
          historyMode: !scratch && nativeHistoryAvailable.value ? historyMode.value : 'local',
          ...(model.value.trim() ? { model: model.value } : {}),
        })
        id = session.id
        if (selectedModel) {
          if (codexDrafts.get('') === selectedModel) codexDrafts.delete('')
          codexDrafts.set(id, selectedModel)
        }
        setDraft(id, text); attachmentsBySession[id] = selectedAttachments
        if (selectedMode !== 'default') setSessionExecutionMode(id, selectedMode)
        clearSessionExecutionMode('new')
        submittedDraft = text
        setDraft('new', ''); attachmentsBySession.new = []; draftKey = id
        if (activeId.value === originalSelection) { activeId.value = id; detail.value = { session, items: [] } }
      }
      userStoppedSessions.delete(id)
      const runId = await api().send(id, message, selectedAttachments.map(file => file.id), reviews.length ? reviews : undefined,
        selectedModel ? { ...selectedModel } : undefined, selectedMode)
      unsent.delete(id)
      if (resumingCodex && runId) pendingCodex.set(id, { runId, text: submittedDraft || message, files: selectedAttachments, references: selectedReferences })
      // Explicitly show current execution immediately; native reading resumes
      // only after the run settles and its transcript is available.
      if (activeId.value === id && transcript.sessionId !== id) void native.select(detail.value)
      native.runAccepted(id)
      const currentDraft = drafts[draftKey] ?? ''
      const submittedPrefix = `${submittedDraft}\n\n`
      if (currentDraft === submittedDraft) setDraft(draftKey, '')
      else if (submittedDraft && currentDraft.startsWith(submittedPrefix)) setDraft(draftKey, currentDraft.slice(submittedPrefix.length))
      attachmentsBySession[draftKey] = []
      await refresh()
      if (selectedModel && codexDrafts.get(id) === selectedModel) codexDrafts.delete(id)
    })
    sending.value = false
  }
  async function attach(files: File[]): Promise<boolean> {
    if (!files.length || attaching.value || running.value || sending.value) return false
    const key = activeId.value || 'new', previous = attachmentsBySession[key] ?? []
    attaching.value = true
    try {
      const imported = await attempt(async () => {
        await importComposerAttachments(
          files,
          previous,
          input => api().importAttachment(input),
          attached => { attachmentsBySession[key] = [...(attachmentsBySession[key] ?? []), attached] },
        )
        return true
      })
      return imported === true
    } finally { attaching.value = false }
  }
  function removeAttachment(id: string): void {
    const key = activeId.value || 'new'
    attachmentsBySession[key] = (attachmentsBySession[key] ?? []).filter(file => file.id !== id)
    forgetAttachmentPreview(id)
  }
  function appendFeedback(id: string, text: string): void { setDraft(id, drafts[id] ? `${drafts[id]}\n\n${text}` : text) }
  function appendReferences(id: string, text: string, added: DraftReference[]): void {
    appendFeedback(id, text)
    const quotes = new Set(added.map(reference => reference.quote))
    const entries = referencesBySession[id] ?? []
    referencesBySession[id] = [...entries.filter(entry => !quotes.has(entry.quote)), ...added]
  }
  function appendPlanFeedback({ sessionId, text, reference }: PlanFeedback): void {
    appendReferences(sessionId, text, [{ kind: 'plan', ...reference }])
  }
  function appendReviewFeedback({ sessionId, text, references }: ReviewFeedback): void {
    if (references?.length) appendReferences(sessionId, text, references.map(reference => ({ kind: 'review', ...reference })))
    else appendFeedback(sessionId, text)
  }
  async function handoff(target: AgentId, instruction: string, id = activeId.value): Promise<boolean> {
    if (!id || sending.value) return false
    sending.value = true
    const success = await attempt(async () => {
      const next = await api().handoff(id, target, instruction)
      await refresh(); if (activeId.value === id) await select(next.id)
      return true
    })
    sending.value = false
    return success === true
  }
  function enqueueFollowUp(textOverride?: string): boolean {
    const id = activeId.value
    if (!id || !running.value || externalRunning.value || attaching.value) return false
    const text = (textOverride ?? drafts[id] ?? '').trim()
    const files = [...(attachmentsBySession[id] ?? [])]
    if (!text && !files.length) return false
    const item: QueuedFollowUp = {
      id: `q-${Date.now()}-${queueSeq++}`,
      text,
      attachments: files,
      executionMode: getSessionExecutionMode(id, persistedExecutionMode(id)),
      createdAt: Date.now(),
    }
    queuedBySession[id] = [...(queuedBySession[id] ?? []), item]
    setDraft(id, '')
    attachmentsBySession[id] = []
    return true
  }
  function removeQueuedFollowUp(queueId: string, sessionId = activeId.value): void {
    if (!sessionId) return
    const list = queuedBySession[sessionId] ?? []
    const removed = list.find(item => item.id === queueId)
    const remaining = list.filter(item => item.id !== queueId)
    queuedBySession[sessionId] = remaining
    if (!remaining.length) immediateSendSessions.delete(sessionId)
    for (const file of removed?.attachments ?? []) forgetAttachmentPreview(file.id)
  }
  function editQueuedFollowUp(queueId: string, sessionId = activeId.value): void {
    if (!sessionId) return
    const list = queuedBySession[sessionId] ?? []
    const target = list.find(item => item.id === queueId)
    if (!target) return
    queuedBySession[sessionId] = list.filter(item => item.id !== queueId)
    const currentText = drafts[sessionId] ?? ''
    setDraft(sessionId, currentText && target.text ? `${target.text}\n\n${currentText}` : (target.text || currentText))
    if (target.attachments.length) {
      attachmentsBySession[sessionId] = [...target.attachments, ...(attachmentsBySession[sessionId] ?? [])]
    }
  }
  function takeQueuedFollowUp(queueId: string, sessionId = activeId.value): QueuedFollowUp | null {
    if (!sessionId) return null
    const list = queuedBySession[sessionId] ?? []
    const target = list.find(item => item.id === queueId) ?? null
    if (target) queuedBySession[sessionId] = list.filter(item => item.id !== queueId)
    return target
  }
  async function sendQueuedItem(sessionId: string, next: QueuedFollowUp): Promise<boolean> {
    drainingSessions.add(sessionId)
    try {
      const selectedModel = codexDrafts.get(sessionId)
      await api().send(
        sessionId,
        next.text,
        next.attachments.map(file => file.id),
        undefined,
        selectedModel ? { ...selectedModel } : undefined,
        next.executionMode,
      )
      native.runAccepted(sessionId)
      await refresh()
      if (selectedModel && codexDrafts.get(sessionId) === selectedModel) codexDrafts.delete(sessionId)
      return true
    } catch (cause) {
      queuedBySession[sessionId] = [next, ...(queuedBySession[sessionId] ?? [])]
      error.value = cause instanceof Error ? cause.message : t('排队消息发送失败。')
      return false
    } finally {
      drainingSessions.delete(sessionId)
    }
  }
  async function drainQueuedFollowUp(sessionId: string): Promise<void> {
    if (drainingSessions.has(sessionId) || userStoppedSessions.has(sessionId) || stoppingForImmediateSend.has(sessionId)) return
    const list = queuedBySession[sessionId]
    if (!list?.length) { immediateSendSessions.delete(sessionId); return }
    const [next, ...rest] = list
    if (!next) return
    queuedBySession[sessionId] = rest
    immediateSendSessions.delete(sessionId)
    await sendQueuedItem(sessionId, next)
  }
  async function sendQueuedNow(queueId: string, sessionId = activeId.value): Promise<boolean> {
    if (!sessionId || drainingSessions.has(sessionId) || stoppingForImmediateSend.has(sessionId) || sending.value || externalRunning.value) return false
    const list = queuedBySession[sessionId]
    const target = list?.find(item => item.id === queueId)
    if (!list || !target) return false
    const currentSession = snapshot.value.sessions.find(item => item.id === sessionId)
      ?? (detail.value?.session.id === sessionId ? detail.value.session : null)
    if (!currentSession || currentSession.archived) return false
    const isRunning = ['starting', 'running', 'awaiting', 'stopping'].includes(currentSession.state)
    if (!isRunning) {
      queuedBySession[sessionId] = list.filter(item => item.id !== queueId)
      userStoppedSessions.delete(sessionId)
      immediateSendSessions.delete(sessionId)
      return sendQueuedItem(sessionId, target)
    }
    queuedBySession[sessionId] = [target, ...list.filter(item => item.id !== queueId)]
    userStoppedSessions.delete(sessionId)
    immediateSendSessions.add(sessionId)
    stoppingForImmediateSend.add(sessionId)
    try {
      await api().stop(sessionId)
    } catch (cause) {
      immediateSendSessions.delete(sessionId)
      error.value = cause instanceof Error ? cause.message : t('暂时无法停止任务。')
      return false
    } finally {
      stoppingForImmediateSend.delete(sessionId)
    }
    await refresh()
    const latest = snapshot.value.sessions.find(item => item.id === sessionId)
    if (!userStoppedSessions.has(sessionId) && immediateSendSessions.has(sessionId) && latest && !latest.archived && (latest.state === 'idle' || latest.state === 'error')) {
      void drainQueuedFollowUp(sessionId)
    }
    return true
  }
  watch(() => snapshot.value.sessions.map(item => `${item.id}:${item.state}:${item.archived ? 1 : 0}`).join('|'), () => {
    for (const item of snapshot.value.sessions) {
      const previous = previousSessionStates.get(item.id)
      previousSessionStates.set(item.id, item.state)
      if (stoppingForImmediateSend.has(item.id)) continue
      const wasRunning = previous !== undefined && ['starting', 'running', 'awaiting', 'stopping'].includes(previous)
      if (wasRunning && (item.state === 'idle' || (item.state === 'error' && immediateSendSessions.has(item.id))) && !item.archived) {
        if (userStoppedSessions.delete(item.id)) { immediateSendSessions.delete(item.id); continue }
        if (queuedBySession[item.id]?.length) void drainQueuedFollowUp(item.id)
        else immediateSendSessions.delete(item.id)
      }
      if (item.state === 'error' || item.archived) {
        userStoppedSessions.delete(item.id)
        immediateSendSessions.delete(item.id)
      }
    }
  })
  async function stop(): Promise<void> {
    if (!activeId.value) return
    immediateSendSessions.delete(activeId.value)
    userStoppedSessions.add(activeId.value)
    await attempt(() => api().stop(activeId.value))
  }
  async function takeOverNativeTurn(turnId: string): Promise<void> {
    const id = activeId.value
    if (!id || takingOver.value) return
    takingOver.value = true
    try { await attempt(async () => { await api().takeOverNativeTurn(id, turnId); await refresh() }) }
    finally { takingOver.value = false }
  }
  async function stopNativeTurn(turnId: string): Promise<void> {
    const id = activeId.value
    if (id) await attempt(() => api().stopNativeTurn(id, turnId))
  }
  async function answer(input: PermissionAnswer): Promise<void> { await attempt(async () => { await api().answer(input); await refresh() }) }
  async function archive(id: string, archived: boolean) {
    return attempt(async () => { await api().archive(id, archived); await refresh(); return true })
  }
  async function deleteSession(id: string): Promise<boolean> {
    const ok = await attempt(async () => {
      await api().deleteSession(id)
      if (activeId.value === id) {
        activeId.value = ''
        detail.value = null
        void native.select(null)
      }
      delete drafts[id]
      delete attachmentsBySession[id]
      clearSessionExecutionMode(id)
      delete queuedBySession[id]
      delete referencesBySession[id]
      codexDrafts.delete(id)
      pendingCodex.delete(id)
      unsent.delete(id)
      userStoppedSessions.delete(id)
      immediateSendSessions.delete(id)
      stoppingForImmediateSend.delete(id)
      await refresh()
      return true
    })
    return ok === true
  }
  async function hideNativeThread(projectId: string, agentId: AgentId, profileId: string, nativeId: string): Promise<boolean> {
    const ok = await attempt(async () => {
      await api().hideNativeThread(projectId, agentId, profileId, nativeId)
      await refresh()
      return true
    })
    return ok === true
  }
  async function rename(target: string | Omit<NativeReadInput, 'cursor'>, title: string) {
    await attempt(async () => {
      const id = typeof target === 'string' ? target : (await api().linkNativeSession(target)).id
      await api().rename(id, title)
      await refresh()
    })
  }
  async function configure(id: AgentId, command: string): Promise<void> { await attempt(async () => { await api().configureAgent(id, command); await refresh() }) }
  async function probeAgent(id: AgentId): Promise<void> {
    if (probing[id]) return
    probing[id] = true
    try { await attempt(async () => { await api().probeAgent(id); await refresh() }) } finally { probing[id] = false }
  }
  async function detect(): Promise<number | null> {
    if (detectingAgents.value) return null
    detectingAgents.value = true
    detectedAgentCount.value = null
    let detected: number | null = null
    try {
      await attempt(async () => {
        const agents = await api().refreshAgents()
        await refresh()
        detected = agents.filter(agent => agent.supported && agent.installed).length
        detectedAgentCount.value = detected
      })
      return detected
    } finally {
      detectingAgents.value = false
    }
  }
  async function reconnect(): Promise<void> { await attempt(async () => { await api().reconnectRuntime(); runtime.value = await api().runtimeStatus(); await refresh() }) }
  async function restartRuntime(): Promise<void> { await attempt(async () => { if (api().restartRuntime) await api().restartRuntime!(); else await api().reconnectRuntime(); runtime.value = await api().runtimeStatus(); await refresh() }) }
  onMounted(() => {
    window.addEventListener('focus', catchUpNative)
    if (window.desktop?.onWindowVisibility) {
      stopWindowVisibility = window.desktop.onWindowVisibility(value => {
        visibilityRevision++
        windowVisible.value = value
        updateNativeWatching()
        if (value) native.catchUp()
      })
      const revision = visibilityRevision
      void window.desktop.windowVisible().then(value => {
        if (!disposed && revision === visibilityRevision) windowVisible.value = value
      }).catch(() => {})
    }
    updateNativeWatching()
    unsubscribe = window.desktop?.onChange(notice => {
      if (notice.reason === 'native-rollout') { native.rolloutChanged(notice.sessionId); return }
      if (notice.reason === 'runtime-status') { void api().runtimeStatus().then(value => { runtime.value = value }).catch(() => {}); return }
      if (notice.reason === 'disconnected') { connected.value = false; return }
      if (!timer) timer = setTimeout(() => { timer = undefined; void synchronize() }, 60)
    })
    void synchronize().finally(() => { loading.value = false })
  })
  onUnmounted(() => { window.removeEventListener('focus', catchUpNative); stopWindowVisibility?.(); disposed = true; native.dispose(); unsubscribe?.(); if (timer) clearTimeout(timer) })
  return { hasUnsent, appendUnsent, externalRunning, takingOver, takeOverNativeTurn, stopNativeTurn, nativeWatching, snapshot, detail, transcript, historyMode, nativeHistoryAvailable, captureNativeView: () => native.captureView(), restoreNativeView: (view: Parameters<typeof native.restoreView>[0]) => native.restoreView(view), showNative: () => native.showNative(), showRuntime: () => native.showRuntime(), refreshNative: () => native.refresh(), earlierNative: () => native.earlier(), activeId, projectId, agentId, model, codexSelection, selectAgentModel, isolated, executionMode, queuedMessages, immediateSending, enqueueFollowUp, sendQueuedNow, removeQueuedFollowUp, editQueuedFollowUp, takeQueuedFollowUp, attachments, attaching, attach, removeAttachment, appendFeedback, appendPlanFeedback, appendReviewFeedback, planReferences, reviewReferences, handoff, draft, error, connectionError, connected, loading, sending, session, running, readyAgents, probing, probeAgent, runtime, reconnect, restartRuntime, select, chooseProject, addProject, removeProject, send, stop, answer, archive, deleteSession, hideNativeThread, rename, configure, detect, detectingAgents, detectedAgentCount, refresh }
}
