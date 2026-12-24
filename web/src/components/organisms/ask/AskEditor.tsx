import { useLayoutEffect, useRef } from 'preact/hooks';
import type { JSX } from 'preact';

import { ORDER, placeSaid, today, understood, type AskWords, type Blank, type Criteria } from '@web/lib/ask';
import { useAsk } from '@web/stores/ask';

type Field = Record<string, string | number | null | undefined>;

/** A field of the editor: its label, its input, with only the attributes it has a value for. */
function AskField({ label, attrs }: { label: string; attrs: Field }) {
  const given = Object.fromEntries(Object.entries(attrs).filter(([, v]) => v !== null && v !== undefined && v !== ''));
  const { value, ...rest } = given;
  return (
    <label>
      {label}
      <input {...(rest as JSX.HTMLAttributes<HTMLInputElement>)} defaultValue={value as string | undefined} />
    </label>
  );
}

/** What a blank's editor asks, as it was opened: the criteria of that moment. */
function AskFields({
  name,
  q,
  words,
  apply,
}: {
  name: Blank;
  q: Criteria;
  words: AskWords;
  apply: (name: Blank) => void;
}) {
  const { change, closeEditor } = useAsk.getState();
  const U = understood();
  return (
    <>
      {name === 'kind' && (
        <div class="ask-kinds" role="radiogroup" aria-label={words.names.kind}>
          {Object.entries(words.kinds).map(([k, text]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={U.kindOf(q) === k ? 'true' : 'false'}
              onClick={() => {
                change({ free: k === 'free', kind: k === 'free' || k === 'all' ? null : k });
                closeEditor(true);
              }}
            >
              {text}
            </button>
          ))}
        </div>
      )}
      {name === 'place' && (
        <>
          <AskField
            label={words.placeLabel}
            attrs={{ name: 'place', type: 'text', value: q.city || q.region || '', autocomplete: 'off', list: 'ask-places', enterkeyhint: 'done' }} // prettier-ignore
          />
          <p class="ask-hint">{words.placeHint}</p>
        </>
      )}
      {name === 'dates' && (
        <>
          <AskField label={words.checkIn} attrs={{ name: 'checkIn', type: 'date', value: q.checkIn, min: today }} />
          <AskField label={words.checkOut} attrs={{ name: 'checkOut', type: 'date', value: q.checkOut, min: today }} />
        </>
      )}
      {name === 'guests' && (
        <AskField
          label={words.names.guests}
          attrs={{ name: 'guests', type: 'number', min: '1', max: '50', value: q.guests || 2, inputmode: 'numeric' }}
        />
      )}
      {name === 'budget' && (
        <AskField
          label={words.budgetLabel}
          attrs={{ name: 'budget', type: 'number', min: '1', value: q.maxPrice, inputmode: 'numeric', placeholder: words.anyPrice }} // prettier-ignore
        />
      )}
      {name !== 'kind' && (
        <button type="button" onClick={() => apply(name)}>
          {words.apply}
        </button>
      )}
      {name === 'dates' && q.checkIn && (
        <button
          type="button"
          class="quiet"
          onClick={() => {
            change({ checkIn: null, checkOut: null, nights: null, month: null });
            closeEditor(true);
          }}
        >
          {words.clear}
        </button>
      )}
      <button type="button" class="quiet" onClick={() => closeEditor(true)}>
        {words.cancel}
      </button>
    </>
  );
}

/**
 * The small editor a blank opens under it, inside the box: its fields, OK, and Annuler. A filled blank leads to the next one
 * still empty; Escape closes it, Enter in a field applies it. Closed, it keeps what it last asked, hidden.
 */
export function AskEditor({ words }: { words: AskWords }) {
  const opened = useAsk(s => s.opened);
  const edit = useAsk(s => s.edit);
  const editor = useRef<HTMLDivElement>(null);

  // Under its blank, inside the box; the focus on its first field, or the kind already chosen.
  useLayoutEffect(() => {
    const box = editor.current;
    if (!box || !opened || !edit) return;
    const form = box.closest('form');
    const blank = document.querySelector(`#ask-sentence [data-blank="${edit.name}"]`);
    if (form && blank) {
      const at = blank.getBoundingClientRect();
      const around = form.getBoundingClientRect();
      box.style.top = `${at.bottom - around.top + 8}px`;
      box.style.left = `${Math.max(8, Math.min(at.left - around.left, around.width - box.offsetWidth - 8))}px`;
    }
    (box.querySelector<HTMLElement>('input, [aria-checked="true"]') || box.querySelector('button'))?.focus();
  }, [edit?.n, opened]);

  const apply = (name: Blank) => {
    const box = editor.current;
    if (!box) return;
    const v = (k: string) => (box.querySelector<HTMLInputElement>(`[name="${k}"]`) || { value: '' }).value.trim();
    const ask = useAsk.getState();
    let q = { ...ask.q };
    if (name === 'place') q = placeSaid(q, v('place'), words.lang);
    if (name === 'dates') {
      const [a, b] = [v('checkIn'), v('checkOut')];
      if (a && b && b <= a) return void box.querySelector<HTMLElement>('[name="checkOut"]')?.focus();
      if (!a !== !b) return void box.querySelector<HTMLElement>(`[name="${a ? 'checkOut' : 'checkIn'}"]`)?.focus();
      Object.assign(q, { checkIn: a || null, checkOut: b || null, nights: a ? understood().nightsBetween(a, b) : null, month: null }); // prettier-ignore
    }
    if (name === 'guests') q.guests = Math.min(50, Math.max(1, Number.parseInt(v('guests'), 10) || 1));
    if (name === 'budget') q.maxPrice = Number(v('budget')) > 0 ? Math.round(Number(v('budget'))) : null;
    ask.closeEditor(false);
    ask.set(q);
    const said = understood().blanks(q, words.lang);
    const next = ORDER.slice(ORDER.indexOf(name) + 1).find(n => said[n].empty);
    if (ORDER.includes(name) && next) ask.openEditor(next);
    else ask.focusOn(`#ask-sentence [data-blank="${name}"]`);
  };

  const keys = (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      useAsk.getState().closeEditor(true);
    }
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && edit) {
      e.preventDefault();
      apply(edit.name);
    }
  };

  return (
    <div
      ref={editor}
      class="ask-edit"
      id="ask-edit"
      role="dialog"
      hidden={!opened}
      aria-label={edit ? words.names[edit.name] : undefined}
      data-blank={edit?.name}
      onKeyDown={keys}
    >
      {edit && <AskFields key={edit.n} name={edit.name} q={edit.q} words={words} apply={apply} />}
    </div>
  );
}
