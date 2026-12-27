import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';

import { CityCombobox } from '@web/components/molecules/CityCombobox';
import {
  CLAUSES,
  ORDER,
  placeSaid,
  said,
  today,
  understood,
  type AskWords,
  type Blank,
  type Criteria,
} from '@web/lib/ask';
import { OPTIONS } from '@web/lib/askSearch';
import { useAsk } from '@web/stores/ask';

type Field = Record<string, string | number | null | undefined>;

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** The blanks whose editor has fields to apply (OK); the others are a choice that applies itself. */
const APPLIED: Blank[] = ['place', 'dates', 'guests', 'budget', 'amenities', 'setting', 'options'];
/** What a clause is when nothing of it is asked: the criteria it takes out. */
const NONE: Partial<Record<Blank, Partial<Criteria>>> = {
  budget: { maxPrice: null },
  rating: { minRating: '' },
  amenities: { amenities: [] },
  options: { pets: false, instant: false, flexibleCancellation: false, verified: false, deals: false },
  language: { writtenIn: '' },
};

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
  const more = words.more;
  // The search page's dates may be a period and its nights instead of two days.
  const [flexible, setFlexible] = useState(Boolean(more && q.flexible));
  const W = words.clauses;
  // A choice among a few (a rating, a language), « Peu importe » first: it applies itself.
  const choice = (pairs: [string, string][], current: string, set: (v: string) => void) => (
    <div class="ask-kinds" role="radiogroup" aria-label={words.names[name]}>
      {[['', W.anything] as [string, string], ...pairs].map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          data-value={v}
          aria-checked={v === current ? 'true' : 'false'}
          onClick={() => {
            set(v);
            closeEditor(true);
          }}
        >
          {cap(text)}
        </button>
      ))}
    </div>
  );
  // Several at once (the amenities, the setting, the options), applied with OK.
  const picks = (pairs: [string, string][], chosen: string[]) => (
    <div class="ask-picks" role="group" aria-label={words.names[name]}>
      {pairs.map(([v, text]) => (
        <label key={v} class="ask-pick">
          <input type="checkbox" name={name} value={v} defaultChecked={chosen.includes(v)} />
          <span>{cap(text)}</span>
        </label>
      ))}
    </div>
  );
  // What « + préciser » offers: what the sentence does not say yet.
  const offered: [Blank, string][] = [
    ...(more && q.city && !q.radius && !q.travel ? [['place', more.around] as [Blank, string]] : []),
    ...(!q.maxPrice ? [['budget', words.names.budget] as [Blank, string]] : []),
    ...CLAUSES.filter(k => {
      const n = NONE[k];
      return k === 'setting' ? !q.settings.length : !n || Object.entries(n).every(([f, v]) => JSON.stringify(q[f]) === JSON.stringify(v)); // prettier-ignore
    }).map(k => [k, words.names[k]] as [Blank, string]),
  ];
  const taken = NONE[name] || (name === 'setting' ? { settings: [] } : null);
  const set = name === 'setting' ? q.settings.length > 0 : taken && Object.entries(taken).some(([f, v]) => JSON.stringify(q[f]) !== JSON.stringify(v)); // prettier-ignore
  return (
    <>
      {name === 'more' && (
        <div class="ask-kinds" role="group" aria-label={words.names.more}>
          {offered.map(([k, text]) => (
            <button key={k + text} type="button" data-clause={k} onClick={() => useAsk.getState().openEditor(k)}>
              {text}
            </button>
          ))}
        </div>
      )}
      {name === 'rating' &&
        choice(
          W.ratings.map(([v, r]) => [v, W.rated.replace('{r}', r)]),
          q.minRating,
          v => change({ minRating: v }),
        )}
      {name === 'language' && choice(W.languages, q.writtenIn, v => change({ writtenIn: v }))}
      {name === 'amenities' && picks(W.amenities, q.amenities)}
      {name === 'setting' && picks(W.settings, q.settings)}
      {name === 'options' &&
        picks(
          W.options,
          OPTIONS.filter(k => q[k]),
        )}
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
      {name === 'place' && !more && (
        <>
          <AskField
            label={words.placeLabel}
            attrs={{ name: 'place', type: 'text', value: q.city || q.region || '', autocomplete: 'off', list: 'ask-places', enterkeyhint: 'done' }} // prettier-ignore
          />
          <p class="ask-hint">{words.placeHint}</p>
        </>
      )}
      {name === 'place' && more && (
        <>
          {/* The search page's: the towns of the world suggested as one types, and how far around them. */}
          <div class="ask-place city-field">
            <label for="city">{words.placeLabel}</label>
            <CityCombobox name="place" value={q.city || q.region || ''} listLabel={more.suggested} />
          </div>
          <label>
            {more.around}
            <select name="radius">
              {more.radii.map(([value, text]) => (
                <option key={value} value={value} selected={value === (q.travel || (q.radius ? String(q.radius) : ''))}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <p class="ask-hint">{words.placeHint}</p>
        </>
      )}
      {name === 'dates' && !flexible && (
        <>
          <AskField label={words.checkIn} attrs={{ name: 'checkIn', type: 'date', value: q.checkIn, min: today }} />
          <AskField label={words.checkOut} attrs={{ name: 'checkOut', type: 'date', value: q.checkOut, min: today }} />
        </>
      )}
      {name === 'dates' && more && flexible && (
        <>
          <AskField label={more.from} attrs={{ name: 'from', type: 'date', value: q.from as string, min: today }} />
          <AskField label={more.to} attrs={{ name: 'to', type: 'date', value: q.to as string, min: today }} />
          <AskField
            label={more.nights}
            attrs={{ name: 'nights', type: 'number', min: '1', max: '30', value: q.nights, inputmode: 'numeric' }}
          />
        </>
      )}
      {name === 'dates' && more && (
        <label class="ask-check">
          <input type="checkbox" name="flexible" checked={flexible} onChange={() => setFlexible(!flexible)} />
          {more.flexible}
        </label>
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
      {APPLIED.includes(name) && (
        <button type="button" onClick={() => apply(name)}>
          {words.apply}
        </button>
      )}
      {APPLIED.includes(name) && name !== 'place' && name !== 'dates' && name !== 'guests' && set && (
        <button
          type="button"
          class="quiet"
          onClick={() => {
            change(taken as Partial<Criteria>);
            closeEditor(true);
          }}
        >
          {W.anything}
        </button>
      )}
      {name === 'dates' && (q.checkIn || (more && q.flexible)) && (
        <button
          type="button"
          class="quiet"
          onClick={() => {
            change({ checkIn: null, checkOut: null, nights: null, month: null, ...(more ? { flexible: false, from: '', to: '' } : {}) }); // prettier-ignore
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
    const blank = document.querySelector(`.ask-line [data-blank="${edit.name}"]`);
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
    const focus = (k: string) => box.querySelector<HTMLElement>(`[name="${k}"]`)?.focus();
    const ask = useAsk.getState();
    let q = { ...ask.q };
    if (name === 'place') {
      const before = q;
      q = placeSaid(q, v('place'), words.lang);
      if (words.more) {
        // How far around: a radius, or a journey from the town; a whole request typed there may say its own days.
        const r = v('radius');
        if (r.includes('-')) Object.assign(q, { travel: r, radius: null });
        else Object.assign(q, { travel: '', ...(r ? { radius: r } : {}) });
        if ((q.month !== null && q.month !== undefined) || (q.checkIn && q.checkIn !== before.checkIn))
          Object.assign(q, { flexible: false, from: '', to: '' });
      }
    }
    const period = name === 'dates' && words.more && box.querySelector<HTMLInputElement>('[name="flexible"]')?.checked;
    if (period) {
      const [from, to, nights] = [v('from'), v('to'), Number.parseInt(v('nights'), 10)];
      if (!from) return void focus('from');
      if (!to || to <= from) return void focus('to');
      if (!(nights >= 1 && nights <= 30)) return void focus('nights');
      Object.assign(q, { flexible: true, from, to, nights, checkIn: null, checkOut: null, month: null });
    } else if (name === 'dates') {
      const [a, b] = [v('checkIn'), v('checkOut')];
      if (a && b && b <= a) return void box.querySelector<HTMLElement>('[name="checkOut"]')?.focus();
      if (!a !== !b) return void box.querySelector<HTMLElement>(`[name="${a ? 'checkOut' : 'checkIn'}"]`)?.focus();
      Object.assign(q, { checkIn: a || null, checkOut: b || null, nights: a ? understood().nightsBetween(a, b) : null, month: null }); // prettier-ignore
      if (words.more) Object.assign(q, { flexible: false, from: '', to: '' });
    }
    if (name === 'guests') q.guests = Math.min(50, Math.max(1, Number.parseInt(v('guests'), 10) || 1));
    if (name === 'budget') q.maxPrice = Number(v('budget')) > 0 ? Math.round(Number(v('budget'))) : null;
    const checked = (k: string) =>
      [...box.querySelectorAll<HTMLInputElement>(`input[name="${k}"]:checked`)].map(input => input.value);
    if (name === 'amenities') q.amenities = checked('amenities');
    if (name === 'setting') {
      // A setting the words do not offer (said by a sentence) is kept.
      const offered = words.clauses.settings.map(([value]) => value);
      q.settings = [...q.settings.filter(x => !offered.includes(x)), ...checked('setting')];
    }
    if (name === 'options') for (const k of OPTIONS) q[k] = checked('options').includes(k);
    ask.closeEditor(false);
    ask.set(q);
    const blanks = said(q, words);
    const at = (ORDER as Blank[]).indexOf(name);
    const next = at < 0 ? undefined : ORDER.slice(at + 1).find(n => blanks[n].empty);
    if (next) ask.openEditor(next);
    else ask.focusOn(`.ask-line [data-blank="${name}"]`);
  };

  const keys = (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => {
    // A key a field answered itself (the suggestions of a place: Enter picks one, Escape closes them) is not the editor's.
    if (e.defaultPrevented) return;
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
