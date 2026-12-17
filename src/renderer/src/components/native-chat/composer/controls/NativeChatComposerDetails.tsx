import { memo, type ComponentProps } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { NativeChatComposerWorkspace } from './NativeChatComposerWorkspace'
import { CodexUsageFooter } from '../../usage/CodexUsageFooter'

import type { NativeChatStructuredComposerTransport } from '../submit/native-chat-structured-composer-transport'

export const NativeChatComposerDetails = memo(function NativeChatComposerDetails(
  props: ComponentProps<typeof NativeChatComposerWorkspace> & {
    structuredTransport?: Pick<NativeChatStructuredComposerTransport, 'contextUsage'>
  }
): React.JSX.Element | null {
  const usage = props.structuredTransport?.contextUsage?.codexUsage
  const shown = useAppStoreKey(
    'settings',
    (settings) => settings?.nativeChatComposerDetails === true
  )
  const details = shown ? <NativeChatComposerWorkspace {...props} /> : null
  return usage ? (
    <div className="flex min-w-0 items-center gap-1">
      <div className="min-w-0 flex-1">{details}</div>
      <CodexUsageFooter usage={usage} working={props.isWorking === true} />
    </div>
  ) : (
    details
  )
})
