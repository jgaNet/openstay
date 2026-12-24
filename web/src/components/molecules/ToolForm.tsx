import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/** A longer text of a form, named by its label (its id given). */
export function AreaField({
  id,
  name,
  label,
  wide = false,
}: {
  id: string;
  name: string;
  label: string;
  wide?: boolean;
}) {
  return (
    <div class={wide ? 'field wide' : 'field'}>
      <label for={id}>{label}</label>
      <textarea id={id} name={name} />
    </div>
  );
}

/** One value of a list, chosen in a form, named by its label (its id given). */
export function ChoiceField({
  id,
  name,
  label,
  options,
}: {
  id: string;
  name: string;
  label: string;
  options: [value: string, text: string][];
}) {
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <select id={id} name={name} required>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A box ticked or not, inside its words. */
export function CheckLabel({ name, label }: { name: string; label: string }) {
  return (
    <label>
      <input type="checkbox" name={name} value={name} />
      {label}
    </label>
  );
}

export type Saved<D> = { data?: D; refusal?: { error: string; message?: string } };

/**
 * One form, saved by one tool (`form[data-form=<tool>]`): its fields are the browser's own, never held by the page, so that what
 * the person types stays as typed; they are filled from what was read when the form is drawn, and from what the tool answered once
 * it is saved. The form checks a value's shape only (a field required, a number); a refusal is shown beside it by its rule's name
 * (`[data-error]`). The button saves, not a submission: a sandboxed frame may not submit a form (no allow-forms); Enter in a field
 * saves it as a submission would.
 */
export function ToolForm<D>({
  name,
  legend,
  from,
  fill,
  save,
  refusedText,
  savedText,
  saveLabel,
  savingLabel,
  onRefused,
  extra,
  children,
}: {
  name: string;
  legend: string;
  /** What the form is filled from when it is drawn. */
  from: D;
  fill(form: HTMLFormElement, from: D): void;
  save(form: HTMLFormElement): Promise<Saved<D>>;
  refusedText(refusal: { error: string; message?: string }): string;
  savedText: string;
  saveLabel: string;
  savingLabel: string;
  onRefused?(text: string): void;
  extra?: ComponentChildren;
  children: ComponentChildren;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<{ error: string; text: string } | null>(null);
  const [done, setDone] = useState('');

  useLayoutEffect(() => {
    if (form.current) fill(form.current, from);
  }, []);

  const send = async () => {
    const node = form.current;
    if (!node || !node.reportValidity()) return;
    setSaving(true);
    setRefusal(null);
    setDone('');
    const outcome = await save(node);
    setSaving(false);
    if (outcome.refusal) {
      const text = refusedText(outcome.refusal);
      setRefusal({ error: outcome.refusal.error, text });
      onRefused?.(text);
      return;
    }
    fill(node, outcome.data as D);
    setDone(savedText);
  };

  return (
    <form
      ref={form}
      data-form={name}
      onKeyDown={event => {
        if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') {
          event.preventDefault();
          void send();
        }
      }}
    >
      <fieldset>
        <legend>{legend}</legend>
        {children}
        <p class="notice error" role="alert" hidden={!refusal} data-error={refusal ? refusal.error : undefined}>
          {refusal ? refusal.text : ''}
        </p>
        <div class="save">
          <button type="button" data-action={`save-${name}`} disabled={saving} onClick={() => void send()}>
            {saving ? savingLabel : saveLabel}
          </button>
          {extra}
          <span class="saved" role="status">
            {done}
          </span>
        </div>
      </fieldset>
    </form>
  );
}
