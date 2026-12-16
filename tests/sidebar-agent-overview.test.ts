import test from 'node:test'
import assert from 'node:assert/strict'
import { formatCompactDuration, sidebarAgentGroups } from '../src/renderer/src/sidebar-agent-overview.ts'
import { discoveryKey, type NativeDiscoveryState } from '../src/renderer/src/native-discovery.ts'
import { completedSince, nativeTurns } from '../src/renderer/src/session-completions.ts'
import { nativeNavigationKey } from '../src/renderer/src/session-navigation.ts'
import type { AgentInfo, Project, Session, Snapshot } from '../src/shared/protocol.ts'

const NOW = 1_760_000_000_000

const projects: Project[] = [
  { id: 'p1', name: 'kona', path: '/tmp/kona', createdAt: NOW - 100_000 },
  { id: 'p2', name: 'mao-jump', path: '/tmp/mao-jump', createdAt: NOW - 100_000 },
]

const agents: AgentInfo[] = [
  { id: 'claude', name: 'Claude Code', installed: true, supported: true },
  { id: 'codex', name: 'Codex', installed: true, supported: true },
]

function makeSession(overrides: Partial<Session> & Pick<Session, 'id' | 'projectId' | 'agentId' | 'title'>): Session {
  return {
    model: '',
    state: 'idle',
    nativeId: null,
    archived: false,
    createdAt: NOW - 60_000,
    updatedAt: NOW - 60_000,
    cwd: '/tmp/kona',
    baseCommit: null,
    worktree: false,
    handoffFrom: null,
    nativeLinked: false,
    historyMode: 'native',
    ...overrides,
  }
}

test('completed sessions have their own count and do not displace working or idle entries', () => {
  const snapshot: Snapshot = {
    projects,
    agents,
    sessions: [
      makeSession({ id: 's-await', projectId: 'p1', agentId: 'claude', title: '审批中', state: 'awaiting', updatedAt: NOW - 30_000 }),
      makeSession({ id: 's-err', projectId: 'p1', agentId: 'codex', title: '失败任务', state: 'error', updatedAt: NOW - 10_000 }),
      makeSession({ id: 's-run', projectId: 'p1', agentId: 'claude', title: '实现总览', state: 'running', updatedAt: NOW - 20_000 }),
      makeSession({ id: 's-idle-old-unread', projectId: 'p2', agentId: 'claude', title: '刚完成', state: 'idle', updatedAt: NOW - 900_000 }),
      makeSession({ id: 's-idle-1', projectId: 'p1', agentId: 'claude', title: '空闲 1', state: 'idle', updatedAt: NOW - 120_000 }),
      makeSession({ id: 's-idle-2', projectId: 'p1', agentId: 'codex', title: '空闲 2', state: 'idle', updatedAt: NOW - 240_000 }),
      makeSession({ id: 's-archived', projectId: 'p1', agentId: 'claude', title: '已归档', state: 'running', archived: true, updatedAt: NOW - 5_000 }),
    ],
    latestRuns: [
      { id: 'r1', sessionId: 's-run', status: 'running', startedAt: NOW - 180_000, endedAt: null },
    ],
  }

  const groups = sidebarAgentGroups(snapshot, {}, NOW, {
    completedUnreadIds: ['s-idle-old-unread', 's-run', 's-err', 's-archived'],
    manualUnread: new Set(['s-idle-2']),
    idleLimit: 1,
  })

  assert.deepEqual(groups.map(group => group.key), ['attention', 'completed', 'working', 'idle'])
  assert.deepEqual(groups[0]!.entries.map(entry => entry.sessionId), ['s-await', 's-err'])
  assert.equal(groups[0]!.entries[0]!.status, 'awaiting')
  assert.equal(groups[0]!.entries[1]!.status, 'error')

  assert.equal(groups[1]!.title, '已完成')
  assert.equal(groups[1]!.total, 1)
  assert.deepEqual(groups[1]!.entries.map(entry => entry.sessionId), ['s-idle-old-unread'])
  assert.equal(groups[1]!.entries[0]!.status, 'completed')
  assert.deepEqual(groups[2]!.entries.map(entry => entry.sessionId), ['s-run'])
  assert.equal(groups[2]!.entries[0]!.timestamp, NOW - 180_000)

  assert.equal(groups[3]!.total, 2)
  assert.deepEqual(groups[3]!.entries.map(entry => entry.sessionId), ['s-idle-2'])
  assert.equal(groups[3]!.entries[0]!.status, 'unread')
})

test('completion detection ignores history, rereads, restores and cancelled turns but catches fast background turns', () => {
  const sessions = ['old', 'fast', 'running', 'restore', 'stopped', 'failed'].map(id =>
    makeSession({ id, projectId: 'p1', agentId: 'codex', title: id }))
  const run = (id: string, status: 'completed' | 'running' | 'cancelled' | 'failed', end = NOW) => ({
    id: `run:${id}`, sessionId: id, startedAt: NOW - 1000, endedAt: status === 'running' ? null : end, status,
  })
  const before: Snapshot = { projects, agents, sessions: sessions.map(s => ({ ...s, archived: s.id === 'restore' })),
    latestRuns: [run('running', 'running'), run('stopped', 'running'), run('failed', 'running')] }
  const after: Snapshot = { projects, agents, sessions, latestRuns: [run('old', 'completed', NOW - 500), run('fast', 'completed'),
    run('running', 'completed', NOW - 10), run('restore', 'completed'), run('stopped', 'cancelled'), run('failed', 'failed')] }
  const completed = [...completedSince(before, after, NOW - 100)]
  assert.deepEqual(completed, ['fast', 'running'])
  assert.equal(completedSince(after, after, NOW - 100).size, 0)
  const groups = sidebarAgentGroups(after, {}, NOW, { completedUnreadIds: completed.reverse(), idleLimit: 1 })
  assert.deepEqual(groups.find(group => group.key === 'completed')?.entries.map(entry => entry.key), ['fast', 'running'])
  assert.equal(sidebarAgentGroups(after, {}, NOW).some(group => group.key === 'completed'), false)
})

test('native results keep profile identity, use the freshest activity, and can be shown before linking', () => {
  const session = makeSession({ id: 'local', projectId: 'p1', agentId: 'codex', nativeId: 'native', profileId: 'other', title: '本地' })
  const snapshot = { projects, agents, sessions: [session] }
  const activity = { turnId: 'turn', state: 'completed' as const, startedAt: NOW - 5000, endedAt: NOW, updatedAt: NOW, observedAt: NOW }
  const thread = { id: 'native', agentId: 'codex' as const, linkedSessionId: null, title: '外部', cwd: '/tmp/kona',
    createdAt: NOW - 10000, updatedAt: NOW, active: false, activity }
  const discovery: NativeDiscoveryState = { [discoveryKey('p1', 'codex')]: {
    projectId: 'p1', agentId: 'codex', profileId: 'main', threads: [thread], cursor: null, checkedAt: NOW,
    loading: false, loaded: true, queued: false, visited: [], error: '', stamp: 'test',
  } }
  const key = nativeNavigationKey('p1', 'codex', 'main', 'native')
  assert.equal(nativeTurns(snapshot, discovery, null).get(key)?.id, key)
  const groups = sidebarAgentGroups(snapshot, discovery, NOW, { completedUnreadIds: [key] })
  assert.deepEqual(groups.map(group => group.key), ['completed', 'idle'])
  assert.equal(groups[0]!.entries[0]!.thread?.id, 'native')
  session.profileId = 'main'
  const observed = { sessionId: session.id, nativeId: thread.id, activity: { ...activity, state: 'running' as const, observedAt: NOW + 1 } }
  const linked = nativeTurns(snapshot, discovery, observed).get(key)
  assert.equal(linked?.id, session.id)
  assert.equal(linked?.activity.state, 'running')
})

test('sidebarAgentGroups promotes active native threads and hides archived linked threads', () => {
  const snapshot: Snapshot = {
    projects,
    agents,
    sessions: [
      makeSession({
        id: 's-linked',
        projectId: 'p1',
        agentId: 'claude',
        title: '原生会话',
        state: 'idle',
        nativeId: 'nat-1',
        nativeLinked: true,
        updatedAt: NOW - 300_000,
      }),
      makeSession({
        id: 's-archived',
        projectId: 'p1',
        agentId: 'claude',
        title: '已归档原生',
        state: 'idle',
        nativeId: 'nat-archived',
        archived: true,
        updatedAt: NOW - 100_000,
      }),
    ],
  }

  const discovery: NativeDiscoveryState = {
    [discoveryKey('p1', 'claude')]: {
      profileId: '',
      loading: false,
      queued: false,
      cursor: null,
      error: '',
      threads: [
        {
          id: 'nat-1',
          agentId: 'claude',
          title: '原生会话',
          cwd: '/tmp/kona',
          createdAt: NOW - 500_000,
          updatedAt: NOW - 20_000,
          active: true,
          activity: { state: 'running', updatedAt: NOW - 10_000, observedAt: NOW - 10_000 },
        },
        {
          id: 'nat-archived',
          agentId: 'claude',
          title: '已归档原生',
          cwd: '/tmp/kona',
          createdAt: NOW - 500_000,
          updatedAt: NOW - 10_000,
          active: true,
        },
        {
          id: 'nat-ext',
          agentId: 'claude',
          title: 'CLI 正在运行',
          cwd: '/tmp/kona',
          createdAt: NOW - 400_000,
          updatedAt: NOW - 15_000,
          active: true,
        },
      ],
    },
  }

  const groups = sidebarAgentGroups(snapshot, discovery, NOW)
  assert.deepEqual(groups.map(group => group.key), ['working'])
  assert.equal(groups[0]!.total, 2)
  assert.deepEqual(groups[0]!.entries.map(entry => entry.title), ['原生会话', 'CLI 正在运行'])
  assert.equal(groups[0]!.entries[0]!.sessionId, 's-linked')
  assert.equal(groups[0]!.entries[1]!.sessionId, undefined)
  assert.equal(groups[0]!.entries[1]!.thread?.id, 'nat-ext')
})

test('formatCompactDuration produces crisp elapsed and relative durations', () => {
  assert.equal(formatCompactDuration(NOW - 20_000, NOW, 'elapsed'), '<1分')
  assert.equal(formatCompactDuration(NOW - 20_000, NOW, 'relative'), '刚刚')
  assert.equal(formatCompactDuration(NOW - 14 * 60_000, NOW, 'elapsed'), '14分')
  assert.equal(formatCompactDuration(NOW - 4 * 3_600_000, NOW, 'relative'), '4小时')
  assert.equal(formatCompactDuration(NOW - 2 * 86_400_000, NOW, 'relative'), '2天')
})
