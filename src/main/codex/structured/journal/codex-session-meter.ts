import type {
  AgentSessionContextUsed,
  CodexSessionUsage
} from '#shared/agent-session/conversation-context/agent-session-context-usage'
import { estimateCostUsd } from '#shared/codex-usage/codex-usage-cost-estimate'
import { LONG_CONTEXT_THRESHOLD_TOKENS } from '#shared/codex-usage/codex-model-pricing'
import { readRecord } from '../../app-server/codex-item-field-readers'

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

type Report = Extract<AgentSessionContextUsed, { kind: 'report' }>

export class CodexSessionMeter {
  private report?: Report
  private totals?: CodexSessionUsage
  private sampledMs = 0
  private measuredTokens = 0
  private lastTps?: number
  private active?: { id: string; start: number }
  private sample?: { item: string; at: number; tokens: number }

  constructor(previous?: AgentSessionContextUsed) {
    if (previous?.kind === 'report' && previous.codexUsage) {
      this.report = previous
      this.totals = previous.codexUsage
      // Older builds persisted estimated samples. Never mix them into measured averages.
      if (previous.codexUsage.measuredTokens !== undefined) {
        this.sampledMs = previous.codexUsage.sampledMs
        this.measuredTokens = previous.codexUsage.measuredTokens
        this.lastTps = previous.codexUsage.lastTps
      }
    }
  }

  // A cumulative frame can be replayed. Price only the increase, with the request's own tier.
  update(report: Report, params: unknown, model: string | null): void {
    const usage = readRecord(readRecord(params).tokenUsage)
    const { inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens } = readRecord(
      usage.total
    )
    if (
      !count(inputTokens) ||
      !count(cachedInputTokens) ||
      !count(outputTokens) ||
      cachedInputTokens > inputTokens
    ) {
      return
    }
    const prior = this.totals
    const previous =
      prior &&
      inputTokens >= prior.inputTokens &&
      outputTokens >= prior.outputTokens &&
      cachedInputTokens >= prior.cachedInputTokens
        ? prior
        : undefined
    const input = inputTokens - (previous?.inputTokens ?? 0)
    const cached = cachedInputTokens - (previous?.cachedInputTokens ?? 0)
    const output = outputTokens - (previous?.outputTokens ?? 0)
    const last = readRecord(usage.last)
    const longInput =
      count(last.inputTokens) && last.inputTokens > LONG_CONTEXT_THRESHOLD_TOKENS
        ? last.inputTokens
        : 0
    const cost = estimateCostUsd(model, {
      inputTokens: input,
      cachedInputTokens: cached,
      cacheWriteTokens: 0,
      outputTokens: output,
      longContextInputTokens: Math.min(input, longInput),
      longContextCachedInputTokens:
        longInput && count(last.cachedInputTokens) ? Math.min(cached, last.cachedInputTokens) : 0,
      longContextCacheWriteTokens: 0,
      longContextOutputTokens:
        longInput && count(last.outputTokens) ? Math.min(output, last.outputTokens) : 0
    })
    const costUsd =
      previous && input === 0 && output === 0
        ? previous.costUsd
        : cost === null || previous?.costUsd === null
          ? null
          : (previous?.costUsd ?? 0) + cost
    report.codexUsage = {
      inputTokens,
      cachedInputTokens,
      outputTokens,
      costUsd,
      ...(count(reasoningOutputTokens) && reasoningOutputTokens <= outputTokens
        ? { reasoningTokens: reasoningOutputTokens }
        : {}),
      ...this.average()
    }
    this.report = report
    this.totals = report.codexUsage
  }

  private average() {
    return {
      measuredTokens: this.measuredTokens,
      lastTps: this.lastTps,
      sampledMs: this.sampledMs,
      averageTps: this.sampledMs ? (this.measuredTokens * 1000) / this.sampledMs : null
    }
  }

  item(method: string, params: unknown, at: number): Report | undefined {
    const { item, startedAtMs, completedAtMs, contentTokenCount } = readRecord(params)
    const { type, id } = readRecord(item)
    if (type !== 'agentMessage' || typeof id !== 'string' || !id) {
      return
    }
    if (method === 'item/started') {
      this.active = count(startedAtMs) ? { id, start: startedAtMs } : undefined
      return
    }
    const active = this.active
    if (!active || active.id !== id) {
      return
    }
    this.active = undefined
    this.sample = undefined
    if (
      count(contentTokenCount) &&
      contentTokenCount > 0 &&
      count(completedAtMs) &&
      completedAtMs > active.start
    ) {
      const duration = completedAtMs - active.start
      this.measuredTokens += contentTokenCount
      this.sampledMs += duration
      this.lastTps = (contentTokenCount * 1000) / duration
    }
    if (!this.report || !this.totals) {
      return
    }
    this.totals = { ...this.totals, ...this.average() }
    this.report = { ...this.report, capturedAt: at, codexUsage: this.totals }
    return this.report
  }

  // Only count new text after the first chunk. Exclude tool pauses and reply boundaries.
  delta(params: unknown, at: number): Report | undefined {
    const { itemId, delta } = readRecord(params)
    if (
      !this.report?.codexUsage ||
      typeof itemId !== 'string' ||
      typeof delta !== 'string' ||
      !delta
    ) {
      return
    }
    const sample = this.sample
    if (!sample || sample.item !== itemId || at < sample.at || at - sample.at > 2000) {
      this.sample = { item: itemId, at, tokens: 0 }
      return
    }
    for (const char of delta) {
      sample.tokens += char.charCodeAt(0) < 128 ? 0.25 : 1
    }
    const elapsed = at - sample.at
    if (elapsed < 750) {
      return
    }
    const liveTps = (sample.tokens * 1000) / elapsed
    this.sample = { item: itemId, at, tokens: 0 }
    return {
      ...this.report,
      capturedAt: at,
      codexUsage: { ...this.report.codexUsage, ...this.average(), liveTps }
    }
  }

  clearReport(): void {
    this.active = undefined
    this.sample = undefined
    this.report = undefined
  }
}
