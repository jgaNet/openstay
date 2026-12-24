import type { ComponentChildren } from 'preact';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useAlert } from '@web/stores/alert';

type Props = {
  /** The disclosure's line (`<summary>`). */
  summary: string;
  /** What the form decides (`data-act`). */
  act: string;
  /** The submit button's words, and whether it is the card's main one. */
  label: string;
  primary?: boolean;
  /** The fields, and any line of help, before the button. */
  children?: ComponentChildren;
  /** Sends the decision, with the form whose fields it reads; the alert box is cleared first. */
  onDecide(form: HTMLFormElement): Promise<unknown>;
};

/**
 * A decision of the administration on one item, behind a disclosure (`details.report`): its form (`form.report-form`), whose
 * button is at work while the decision is sent.
 */
export function DecisionForm({ summary, act, label, primary = false, children, onDecide }: Props) {
  const [busy, run] = useBusy();
  const hide = useAlert(state => state.hide);
  return (
    <details class="report">
      <summary>{summary}</summary>
      <form
        class="report-form"
        data-act={act}
        onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          void run(async () => {
            hide();
            await onDecide(form);
          });
        }}
      >
        {children}
        <Button class={primary ? 'pill-btn primary' : 'pill-btn'} type="submit" busy={busy}>
          {label}
        </Button>
      </form>
    </details>
  );
}

/** The trimmed value of a form's field. */
export const valueOf = (form: HTMLFormElement, name: string): string =>
  String((form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? '').trim();
