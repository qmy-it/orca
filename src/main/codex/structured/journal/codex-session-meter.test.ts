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
  expect(sample('b', 10000)?.averageTps).toBe(3)
  expect(used.codexUsage?.liveTps).toBeUndefined()
})
