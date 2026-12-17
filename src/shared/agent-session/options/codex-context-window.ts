import type { SessionOptionDescriptor } from '../../native-chat/input/native-chat-session-options'

const CODEX_CONTEXT_WINDOWS = [
  'default',
  '272000',
  '300000',
  '400000',
  '500000',
  '700000',
  '872000'
] as const

export function codexWindowDescriptor(currentValue: string): SessionOptionDescriptor {
  return {
    id: 'contextWindow',
    label: 'Context window',
    kind: {
      type: 'select',
      currentValue,
      choices: CODEX_CONTEXT_WINDOWS.map((value) => ({
        value,
        label: value === 'default' ? 'Default' : `${Number(value) / 1000}K`
      }))
    },
    transport: 'agent-session',
    settable: true,
    valueSource: 'reported'
  }
}

export function isCodexContextWindow(
  value: unknown
): value is (typeof CODEX_CONTEXT_WINDOWS)[number] {
  return CODEX_CONTEXT_WINDOWS.some((choice) => choice === value)
}

export function codexWindowConfig(value: unknown) {
  return isCodexContextWindow(value) && value !== 'default'
    ? { model_context_window: Number(value) }
    : undefined
}
