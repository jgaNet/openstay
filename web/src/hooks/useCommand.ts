import { useCallback } from 'preact/hooks';

import { fill, S, words, type CallOptions, type Outcome } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

export type CommandOptions = CallOptions & {
  /** A refusal is answered, not shown: for a page that sends several commands and says what each became. */
  quiet?: boolean;
};

/** The words a refusal is said in: the page's for the rule's name, or « refused: <name> ». */
export function reason(name: string | undefined): string {
  const T = words();
  return T.errors?.[name ?? ''] ?? fill(T.errors?.unknown ?? '{name}', { name: name || '?' });
}

/**
 * Sends a command as the site does (api.js's `page().command`): answered at once (200, 201) or accepted (202) and followed to its
 * outcome. A refusal is shown in the alert box and answered null, or answered with `quiet`; a token gone signs out, and goes to the
 * sign-in page, or where `onSignedOut` sends the person (api.js's `onSignedOut`: back to this page after signing in, or nowhere).
 */
export function useCommand(onSignedOut?: () => void) {
  const show = useAlert(state => state.show);
  const signOut = useSession(state => state.signOut);
  return useCallback(
    async (
      path: string,
      { method = 'POST', quiet = false, ...options }: CommandOptions = {},
    ): Promise<Outcome | null> => {
      const T = words();
      const refuse = (kind: 'notice' | 'error', error: string | undefined, message: string): Outcome | null => {
        if (quiet) return { status: kind === 'notice' ? 'PENDING' : 'ERROR', error, message };
        show(kind, message);
        return null;
      };
      const accepted = await S().call<{ operationId?: string; error?: string }>(path, { method, ...options });
      if (accepted.status === 401) {
        if (onSignedOut) {
          signOut(false);
          onSignedOut();
        } else signOut();
        return null;
      }
      if (accepted.status === 200 || accepted.status === 201) return { status: 'SUCCESS', result: accepted.data };
      if (accepted.status !== 202) {
        const error = accepted.data?.error;
        return refuse('error', error, accepted.status === 400 ? T.badShape : reason(error));
      }
      const outcome = await S().settled(String(accepted.data?.operationId), options.auth);
      if (outcome.status === 'PENDING') return refuse('notice', undefined, T.stillPending);
      if (outcome.status !== 'SUCCESS') return refuse('error', outcome.error, reason(outcome.error));
      return outcome;
    },
    [show, signOut, onSignedOut],
  );
}
