import { expect, it } from 'vitest'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER
} from '../host/testing/structured-agent-session-queued-message-rig.test-fixture'
import {
  HOST_TEST_SESSION as SESSION,
  hostTestOperationId
} from '../host/testing/structured-agent-session-host-test-data.test-fixture'
import { eventually } from '../host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'

it('retires only an idle child for a window change and preserves the pick across the next send', async () => {
  const rig = await createQueuedMessageTestRig({ restartable: true })
  try {
    const { sessions } = rig.host.collaboratorsForTests()
    const record = () => rig.store.getRecord(SESSION)!
    const pick = (value: string) => {
      const key = 'contextWindow'
      return rig.host.mutations.setOption(QUEUED_RIG_CALLER, {
        envelope: {
          ...rig.envelope({ key, value }, 'agentSession.setOption', hostTestOperationId()),
          expectedRuntimeFence: record().lease.runtimeFence
        },
        key,
        value
      })
    }
    await eventually(() => expect(sessions.get(SESSION)?.child?.phase).toBe('ready'))
    const original = record().providerHandleChain
    expect(await pick('9999999')).toMatchObject({ ok: false })
    const result = await pick('500000')
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true })
    expect(sessions.get(SESSION)?.child).toBeNull()
    expect(record().options?.contextWindow).toBe('500000')
    expect((await rig.host.mutations.readOptions(SESSION)).current.contextWindow).toBe('500000')
    expect(record().providerHandleChain).toEqual(original)
    expect(await pick('default')).toMatchObject({ ok: true })
    expect(record().options?.contextWindow).toBeUndefined()
    expect((await rig.host.mutations.readOptions(SESSION)).current.contextWindow).toBe('default')
    expect(await pick('500000')).toMatchObject({ ok: true })
    await rig.workingSend({ fence: record().lease.runtimeFence })
    expect(record().providerHandleChain.at(-1)?.handle.nativeId).toBe(
      original.at(-1)?.handle.nativeId
    )
    expect(await pick('default')).toMatchObject({ ok: false })
    expect(record().options?.contextWindow).toBe('500000')
    expect(sessions.get(SESSION)?.child?.phase).toBe('ready')
  } finally {
    await rig.dispose()
  }
})
