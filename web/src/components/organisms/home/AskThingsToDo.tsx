import { goTo } from './HomeTabs';

export type AskThingsToDoCopy = {
  form: string;
  lead: string;
  at: string;
  on: string;
  end: string;
  place: string;
  placeHolder: string;
  dayLabel: string;
  go: string;
  examples: string;
  suggestions: { text: string; place: string; when: 'today' | 'saturday' }[];
};

/** The next Saturday from a day (the day itself when it is one): "ce week-end". */
export function saturday(today: string): string {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * The third question of the home page: what to do somewhere, on a day. Sent, it opens the traveller's calendar, which finds the
 * events and the places to visit around that place on that day (`calendar/?place=…&day=…`), once the person is signed in.
 */
export function AskThingsToDo({ copy, today, base = '' }: { copy: AskThingsToDoCopy; today: string; base?: string }) {
  const submit = (e: Event) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    goTo('calendar', { place: String(f.get('place') || '').trim(), day: String(f.get('day') || '') || today }, base);
  };
  const suggest = (s: AskThingsToDoCopy['suggestions'][number]) => {
    const form = document.getElementById('ask-do') as HTMLFormElement;
    (form.elements.namedItem('place') as HTMLInputElement).value = s.place;
    (form.elements.namedItem('day') as HTMLInputElement).value = s.when === 'saturday' ? saturday(today) : today;
    form.querySelector<HTMLElement>('.ask-submit')?.focus();
  };
  return (
    <>
      <form class="ask ask-fields" id="ask-do" aria-label={copy.form} onSubmit={submit}>
        <p class="ask-sentence">
          {copy.lead} {copy.at}{' '}
          <input
            class="blank-field wide"
            name="place"
            required
            maxLength={120}
            list="ask-places"
            autocomplete="off"
            aria-label={copy.place}
            placeholder={copy.placeHolder}
          />{' '}
          {copy.on}{' '}
          <input
            class="blank-field"
            type="date"
            name="day"
            required
            min={today}
            value={today}
            aria-label={copy.dayLabel}
          />
          {copy.end}
        </p>
        <button type="submit" class="ask-submit">
          {copy.go}
        </button>
      </form>
      <div class="chips" aria-label={copy.examples}>
        {copy.suggestions.map(s => (
          <button key={s.text} type="button" class="tab-chip" onClick={() => suggest(s)}>
            {s.text}
          </button>
        ))}
      </div>
    </>
  );
}
