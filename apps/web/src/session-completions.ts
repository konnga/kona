import type { NativeTurnActivity } from '@kona/shared/native-history'
import type { Snapshot } from '@kona/shared/protocol'
import type { NativeDiscoveryState } from './native-discovery'
import { nativeNavigationKey } from './session-navigation'

// A short turn can start and end between two snapshots. A rename or restore is not a new turn.
export function completedSince(previous: Snapshot, current: Snapshot, since: number) {
  const before = new Map(previous.latestRuns?.map(run => [run.sessionId, run]))
  const previousSessions = new Map(previous.sessions.map(session => [session.id, session]))
  const completed = new Set<string>()
  for (const run of current.latestRuns ?? []) {
    if (run.status !== 'completed' || previousSessions.get(run.sessionId)?.archived) continue
    const last = before.get(run.sessionId)
    if (last?.id === run.id && last.status === 'completed') continue
    if (last?.status === 'running' || (run.endedAt ?? run.startedAt) >= since) completed.add(run.sessionId)
  }
  return completed
}

type ObservedTurn = { sessionId: string; nativeId: string; activity: NativeTurnActivity }

// Use the same profile-scoped identity before and after linking a native thread.
export function nativeTurns(snapshot: Snapshot, discovery: NativeDiscoveryState, observed: ObservedTurn | null) {
  const turns = new Map<string, { id: string; activity: NativeTurnActivity }>()
  const linked = new Map<string, string>()
  for (const session of snapshot.sessions) {
    if (!session.nativeId) continue
    const key = nativeNavigationKey(session.projectId, session.agentId, session.profileId ?? '', session.nativeId)
    linked.set(key, session.id)
    if (observed?.sessionId === session.id && observed.nativeId === session.nativeId)
      turns.set(key, { id: session.id, activity: observed.activity })
  }
  for (const scan of Object.values(discovery)) for (const thread of scan.threads) {
    if (!thread.activity) continue
    const key = nativeNavigationKey(scan.projectId, scan.agentId, scan.profileId, thread.id)
    if ((turns.get(key)?.activity.observedAt ?? -1) < thread.activity.observedAt)
      turns.set(key, { id: linked.get(key) ?? key, activity: thread.activity })
  }
  return turns
}
