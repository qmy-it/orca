import { useEffect, useState } from 'react'
import { Gauge } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import type { CodexSessionUsage } from '../../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import { useContextCardOpen } from './NativeChatContextUsageRing'

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const tokens = (n: number) => `${n.toLocaleString('en-US')} tok`
const speed = (n?: number | null) => (n == null ? '—' : `${n.toFixed(1)} t/s`)

export function CodexUsageFooter({
  usage,
  working
}: {
  usage: CodexSessionUsage
  working: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { open, setOpen, setOpenAfterHover } = useContextCardOpen()
  const [expired, setExpired] = useState<CodexSessionUsage | null>(null)
  useEffect(() => {
    if (usage.liveTps === undefined) {
      return
    }
    const timer = setTimeout(() => setExpired(usage), 2000)
    return () => clearTimeout(timer)
  }, [usage])
  const {
    inputTokens: input,
    cachedInputTokens: cached,
    outputTokens: output,
    costUsd,
    measuredTokens,
    reasoningTokens,
    lastTps,
    sampledMs
  } = usage
  const live = working && expired !== usage ? usage.liveTps : undefined
  const average = measuredTokens ? usage.averageTps : null
  const realtime = live == null ? '—' : `≈${speed(live)}`
  const cost = costUsd === null ? '—' : `$${costUsd.toFixed(3)}`
  const total = input + output
  const title = t('components.native-chat.contextUsage.tokens', 'Session tokens')
  const rows = open
    ? [
        [
          t('components.native-chat.contextUsage.hit', 'Cache hit'),
          input ? `${((100 * cached) / input).toFixed(1)}%` : '—'
        ],
        [t('components.native-chat.contextUsage.input', 'Uncached input'), tokens(input - cached)],
        [t('components.native-chat.contextUsage.cached', 'Cache read'), tokens(cached)],
        [t('components.native-chat.contextUsage.output', 'Total output'), tokens(output)],
        [
          t('components.native-chat.contextUsage.reasoning', 'Of which reasoning'),
          reasoningTokens == null ? '—' : tokens(reasoningTokens)
        ],
        [t('components.native-chat.contextUsage.cost', 'Estimated API cost'), cost],
        [
          t('components.native-chat.contextUsage.measured', 'Measured text'),
          measuredTokens ? tokens(measuredTokens) : '—'
        ],
        [
          t('components.native-chat.contextUsage.duration', 'Text generation time'),
          measuredTokens ? `${(sampledMs / 1000).toFixed(3)} s` : '—'
        ],
        [t('components.native-chat.contextUsage.live', 'Live text speed'), realtime],
        [t('components.native-chat.contextUsage.last', 'Last measured speed'), speed(lastTps)],
        [t('components.native-chat.contextUsage.average', 'Average text speed'), speed(average)]
      ]
    : []
  return (
    <div
      className="mt-1 min-w-0 max-w-full pr-3"
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') {
          setOpenAfterHover(true)
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') {
          setOpenAfterHover(false)
        }
      }}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost-muted"
            size="xs"
            className="h-5.5 max-w-full"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.preventDefault()
              setOpen(true)
            }}
          >
            <Gauge className="size-3" aria-hidden />
            <span className="truncate text-2xs tabular-nums">
              {t(
                'components.native-chat.contextUsage.summary',
                '{{total}} tokens · {{cost}} · {{speed}}',
                {
                  total: compact.format(total),
                  cost,
                  speed: live == null ? speed(average) : realtime
                }
              )}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          aria-label={title}
          className="w-72"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <dl className="space-y-2 p-4 text-xs tabular-nums">
            <div className="flex justify-between border-b pb-2 font-medium">
              <dt>{title}</dt>
              <dd>{tokens(total)}</dd>
            </div>
            {rows.map(([name, value]) => (
              <div key={name} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </PopoverContent>
      </Popover>
    </div>
  )
}
