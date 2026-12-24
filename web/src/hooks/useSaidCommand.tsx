import type { ComponentChildren } from 'preact';
import { useCallback } from 'preact/hooks';

import { MarkupText } from '@web/components/atoms/MarkupText';
import { useCommand, type CommandOptions } from '@web/hooks/useCommand';
import type { Outcome } from '@web/lib/akoste';
import { useAlert, type AlertKind } from '@web/stores/alert';

/**
 * A command sent as `useCommand()` sends it, its refusal said in the page's words as the site said them: a word of the dictionary
 * that carries a link is drawn with its link (MarkupText), in the page's alert box or in the one `say` names. Answers the outcome
 * of a command that succeeded, or null.
 */
export function useSaidCommand(say?: (kind: AlertKind, message: ComponentChildren) => void) {
  const command = useCommand();
  const show = useAlert(state => state.show);
  return useCallback(
    async (path: string, options: Omit<CommandOptions, 'quiet'> = {}): Promise<Outcome | null> => {
      const outcome = await command(path, { ...options, quiet: true });
      if (!outcome) return null;
      if (outcome.status === 'SUCCESS') return outcome;
      (say ?? show)(outcome.status === 'PENDING' ? 'notice' : 'error', <MarkupText text={outcome.message ?? ''} />);
      return null;
    },
    [command, show, say],
  );
}
