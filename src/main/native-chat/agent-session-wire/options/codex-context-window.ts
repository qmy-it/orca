import { isCodexContextWindow } from '../../../../shared/agent-session/options/codex-context-window'
import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { AgentSessionOptionResult } from '../../../../shared/agent-session/agent-session-wire'
import type { StructuredAgentSessionMutationContext } from '../operations/structured-agent-session-mutation-context'
import type {
  AgentSessionTurnContext,
  TurnOutcome
} from '../operations/structured-agent-session-turns'
import { unchangedStructuredAgentSessionChild } from '../termination/structured-agent-session-unchanged-child'
import { contextStructuredAgentSessionCurrentWork } from '../observations/structured-agent-session-current-work'
import { isQueuedAgentJournalSubmission } from '../../../../shared/agent-session/requests/agent-session-queued-submission'

// Codex reads the window only at thread start/resume. Retire the idle child under the send lock.
export async function setCodexContextWindow(
  context: StructuredAgentSessionMutationContext,
  ctx: AgentSessionTurnContext,
  { value, envelope }: { value: string; envelope: { expectedRuntimeFence?: number | null } }
): Promise<TurnOutcome<AgentSessionOptionResult>> {
  const { sessionId, journal } = ctx
  const current = context.deps.store.getRecord(sessionId)
  if (
    current?.providerSwitchedAtFence !== undefined &&
    envelope.expectedRuntimeFence != null &&
    envelope.expectedRuntimeFence < current.providerSwitchedAtFence
  ) {
    return {
      ok: false,
      refusal: refuse(
        'agent_session_checkpoint_stale',
        { reason: 'fenceStale', currentFence: current.lease.runtimeFence },
        'The chat switched agents; pick an option for the current agent.'
      )
    }
  }
  const reject = (message: string) => ({
    ok: false as const,
    refusal: refuse('agent_session_operation_invalid', { reason: 'optionRejected' }, message)
  })
  if (ctx.agent !== 'codex' || !isCodexContextWindow(value)) {
    return reject('Unsupported Codex context window.')
  }
  const session = context.sessions.get(sessionId)
  const child = session?.child
  const key = 'contextWindow'
  if ((current?.options?.[key] ?? 'default') !== value) {
    const unchanged =
      session && child ? unchangedStructuredAgentSessionChild(session, child) : undefined
    const busy = () =>
      context.childWorkOpen(sessionId) || context.deps.adapter.holdsDispatch?.(sessionId) === true
    const work = await contextStructuredAgentSessionCurrentWork(ctx)
    if (
      work.working() ||
      work.hasActionablePrompt() ||
      busy() ||
      (child && child.phase !== 'ready') ||
      (await journal.reads.input({ kind: 'recoverable-submissions' })).submissions.some(
        isQueuedAgentJournalSubmission
      ) ||
      (await journal.reads.pendingSubmissions()).length > 0
    ) {
      return reject('Wait for this chat to finish before changing its context window.')
    }
    if (child && unchanged) {
      await context.stopAgent(sessionId, {
        cause: 'evict',
        resting: true,
        onlyIf: () => unchanged() && !busy()
      })
      if (session.child) {
        return reject('This chat is still busy. Try again when idle.')
      }
    }
    // Idle eviction advances the fence. Accept only the release of our own generation.
    const record = context.deps.store.getRecord(sessionId)
    if (
      !record ||
      (child &&
        (record.lease.claimStatus !== 'released' ||
          record.lease.deathEvidence?.ownerFence !== ctx.fence))
    ) {
      return reject('The session changed while applying the window.')
    }
    const options = { ...record.options }
    if (value === 'default') {
      delete options[key]
    } else {
      options[key] = value
    }
    await context.deps.store.replaceSessionOptions({
      sessionId,
      fence: child ? record.lease.runtimeFence : ctx.fence,
      options,
      now: ctx.now()
    })
    ctx.publish()
  }
  return { ok: true, value: { key, value, options: { [key]: value } } }
}
