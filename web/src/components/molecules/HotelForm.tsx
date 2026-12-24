import type { ComponentChildren } from 'preact';

import { useBusy } from '@web/hooks/useBusy';
import { useAlert } from '@web/stores/alert';

// The field lives in its own module, so that a page or a view that draws fields only does not take the alert box with it.
export { HotelField } from './HotelField';

/** A longer text of a hotel's form. */
export function HotelArea({ name, label, value = '' }: { name: string; label: string; value?: string }) {
  return (
    <div class="field">
      <label>{label}</label>
      <textarea name={name} rows={3} defaultValue={value} />
    </div>
  );
}

/** The value of a field of a form, by its name. */
export const valueOf = (form: HTMLFormElement, name: string): string =>
  (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? '';

/**
 * A form of the hotels page (`.hotel-form`, validated by the API, not the browser): sent, its submit button shows it at work,
 * the alert box is emptied, and what it does runs with the form's fields.
 */
export function HotelForm({
  class: className = '',
  onSend,
  children,
}: {
  class?: string;
  onSend: (form: HTMLFormElement) => Promise<unknown>;
  children: (busy: boolean) => ComponentChildren;
}) {
  const [busy, run] = useBusy();
  return (
    <form
      class={'hotel-form ' + className}
      noValidate
      onSubmit={e => {
        e.preventDefault();
        const form = e.currentTarget;
        void run(async () => {
          useAlert.getState().hide();
          await onSend(form);
        });
      }}
    >
      {children(busy)}
    </form>
  );
}
