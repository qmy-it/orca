import { expect, it } from 'vitest'
import { AgentSessionContextUsageSchema } from '../../../../shared/agent-session/conversation-context/agent-session-context-usage-schema'
import { readCodexContextUsage } from './codex-context-usage'
import { CodexSessionMeter } from './codex-session-meter'

it('keeps cumulative spend across replay, compaction and model changes without billing cached input twice', () => {
  let meter = new CodexSessionMeter()
  const report = (inputTokens: number, model: string) => {
    const params = {
      tokenUsage: {
        last: { totalTokens: 500 },
        modelContextWindow: 475000,
        total: { inputTokens, cachedInputTokens: 800, outputTokens: 100 }
      }
    }
    const used = readCodexContextUsage(params, 1)?.used
    if (used?.kind !== 'report') {
      throw new Error('Missing report')
    }
    meter.update(used, params, model)
    return used
  }
  const first = report(1000, 'gpt-6.3-astra')
  expect(first.codexUsage?.costUsd).toBeCloseTo(0.00592, 8)
  meter = new CodexSessionMeter(AgentSessionContextUsageSchema.parse({ used: first }).used)
  expect(report(1000, 'gpt-6.1-terra').codexUsage).toEqual(first.codexUsage)
  meter.clearReport()
  expect(report(2000, 'gpt-6.1-terra').codexUsage?.costUsd).toBeCloseTo(0.00692, 8)
  expect(report(2100, 'unknown').codexUsage?.costUsd).toBeNull()
})

it('counts only new text in the same active stream and never persists a live reading', () => {
  const meter = new CodexSessionMeter()
  const params = {
    tokenUsage: {
      last: { totalTokens: 500 },
      modelContextWindow: 475000,
      total: { inputTokens: 1000, cachedInputTokens: 800, outputTokens: 100 }
    }
  }
  const used = readCodexContextUsage(params, 1)?.used
  if (used?.kind !== 'report') {
    throw new Error('Missing report')
  }
  meter.update(used, params, 'gpt-6.3-astra')
  const sample = (itemId: string, at: number) =>
    meter.delta({ itemId, delta: '中文abcd' }, at)?.codexUsage
  expect(sample('a', 0)).toBeUndefined()
  expect(sample('a', 1000)?.liveTps).toBe(3)
  expect(sample('a', 8000)).toBeUndefined()
  expect(sample('b', 9000)).toBeUndefined()
  expect(sample('b', 10000)?.averageTps).toBeNull()
  expect(used.codexUsage?.liveTps).toBeUndefined()
})

it('weights completed text by native duration across resume, ignoring missing counts and repeated completions', () => {
  const params = {
    tokenUsage: {
      last: { totalTokens: 120 },
      modelContextWindow: 475000,
      total: {
        inputTokens: 1000,
        cachedInputTokens: 500,
        outputTokens: 300,
        reasoningOutputTokens: 100
      }
    }
  }
  const used = readCodexContextUsage(params, 1)?.used
  if (used?.kind !== 'report') {
    throw new Error('Missing report')
  }
  let meter = new CodexSessionMeter()
  const item = { id: 'a', type: 'agentMessage' }
  meter.item('item/started', { item, startedAtMs: 100 }, 100)
  const completion = { item, completedAtMs: 1100, contentTokenCount: 80 }
  meter.item('item/completed', completion, 1100)
  meter.item('item/completed', completion, 1101)
  meter.update(used, params, 'gpt-6.1-terra')
  expect(used.codexUsage).toMatchObject({
    measuredTokens: 80,
    sampledMs: 1000,
    averageTps: 80,
    reasoningTokens: 100
  })
  meter = new CodexSessionMeter(AgentSessionContextUsageSchema.parse({ used }).used)
  meter.item('item/started', { item, startedAtMs: 2000 }, 2000)
  meter.item('item/completed', { item, completedAtMs: 2800, contentTokenCount: null }, 2800)
  meter.item('item/started', { item, startedAtMs: 9000 }, 9000)
  const result = meter.item(
    'item/completed',
    { item, completedAtMs: 12000, contentTokenCount: 120 },
    12000
  )
  expect(result?.codexUsage).toMatchObject({
    measuredTokens: 200,
    sampledMs: 4000,
    averageTps: 50,
    lastTps: 40
  })
})
