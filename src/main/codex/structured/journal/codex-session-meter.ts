import type {
  AgentSessionContextUsed,
  CodexSessionUsage
} from '../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import { estimateCostUsd } from '../../../codex-usage/codex-usage-cost-estimate'
import { LONG_CONTEXT_THRESHOLD_TOKENS } from '../../../codex-usage/codex-model-pricing'
import { readRecord } from '../../app-server/codex-item-field-readers'

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

type Report = Extract<AgentSessionContextUsed, { kind: 'report' }>

export class CodexSessionMeter {
  private report?: Report
  private totals?: CodexSessionUsage
  private sampledMs = 0
  private sampledTokens = 0
  private sample?: { item: string; at: number; tokens: number }

  constructor(previous?: AgentSessionContextUsed) {
    if (previous?.kind === 'report' && previous.codexUsage) {
      this.report = previous
      this.totals = previous.codexUsage
      this.sampledMs = previous.codexUsage.sampledMs
      this.sampledTokens = ((previous.codexUsage.averageTps ?? 0) * this.sampledMs) / 1000
    }
  }

  // A cumulative frame can be replayed. Price only the increase, with the request's own tier.
  update(report: Report, params: unknown, model: string | null): void {
    const usage = readRecord(readRecord(params).tokenUsage)
    const { inputTokens, cachedInputTokens, outputTokens } = readRecord(usage.total)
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
      outputTokens: output,
      longContextInputTokens: Math.min(input, longInput),
      longContextCachedInputTokens:
        longInput && count(last.cachedInputTokens) ? Math.min(cached, last.cachedInputTokens) : 0,
      longContextOutputTokens:
        longInput && count(last.outputTokens) ? Math.min(output, last.outputTokens) : 0
    })
    const costUsd =
      previous && input === 0 && output === 0
        ? previous.costUsd
        : cost === null || previous?.costUsd === null
          ? null
          : (previous?.costUsd ?? 0) + cost
    report.codexUsage = { inputTokens, cachedInputTokens, outputTokens, costUsd, ...this.average() }
    this.report = report
    this.totals = report.codexUsage
  }

  private average(): Pick<CodexSessionUsage, 'sampledMs' | 'averageTps'> {
    return {
      sampledMs: this.sampledMs,
      averageTps: this.sampledMs ? (this.sampledTokens * 1000) / this.sampledMs : null
    }
  }

  // Only count new text after the first chunk. Exclude tool pauses and reply boundaries.
  delta(params: unknown, at: number): Report | undefined {
    const { itemId, delta } = readRecord(params)
    if (typeof itemId !== 'string' || typeof delta !== 'string' || !delta) {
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
    this.sampledTokens += sample.tokens
    this.sampledMs += elapsed
    this.sample = { item: itemId, at, tokens: 0 }
    if (this.report?.codexUsage) {
      return {
        ...this.report,
        capturedAt: at,
        codexUsage: { ...this.report.codexUsage, ...this.average(), liveTps }
      }
    }
    return undefined
  }

  clearReport(): void {
    this.sample = undefined
    this.report = undefined
  }
}
