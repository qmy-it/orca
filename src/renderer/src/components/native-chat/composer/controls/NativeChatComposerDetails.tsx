import { memo, useMemo, type ComponentProps } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { NativeChatComposerWorkspace } from './NativeChatComposerWorkspace'
import { CodexUsageFooter } from '../../usage/CodexUsageFooter'

import type { NativeChatStructuredComposerTransport } from '../submit/native-chat-structured-composer-transport'

type WorkspaceProps = ComponentProps<typeof NativeChatComposerWorkspace>

// Session updates replace the transport even when the workspace stays the same.
export function useWorkspaceProps(
  terminalTabId: string,
  transport: WorkspaceProps['structuredTransport'],
  isWorking: boolean
): WorkspaceProps {
  const structured = transport !== undefined
  const { worktreeId, runtimeEnvironmentId, pendingCreationId } = transport ?? {}
  return useMemo(
    () => ({
      terminalTabId,
      isWorking,
      structuredTransport: structured
        ? { worktreeId, runtimeEnvironmentId: runtimeEnvironmentId ?? null, pendingCreationId }
        : undefined
    }),
    [terminalTabId, isWorking, structured, worktreeId, runtimeEnvironmentId, pendingCreationId]
  )
}

export const NativeChatComposerDetails = memo(function NativeChatComposerDetails(
  props: WorkspaceProps & {
    codexUsage?: NonNullable<NativeChatStructuredComposerTransport['contextUsage']>['codexUsage']
  }
): React.JSX.Element | null {
  const { codexUsage: usage, ...workspaceProps } = props
  const shown = useAppStoreKey(
    'settings',
    (settings) => settings?.nativeChatComposerDetails === true
  )
  const details = shown ? <NativeChatComposerWorkspace {...workspaceProps} /> : null
  return usage ? (
    <div className="flex min-w-0 items-center gap-1">
      <div className="min-w-0 flex-1">{details}</div>
      <CodexUsageFooter usage={usage} working={props.isWorking === true} />
    </div>
  ) : (
    details
  )
})
