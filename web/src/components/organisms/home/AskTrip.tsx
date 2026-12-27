import { goTo } from './HomeTabs';

export type AskTripCopy = {
  form: string;
  lead: string;
  named: string;
  from: string;
  to: string;
  end: string;
  name: string;
  fromLabel: string;
  toLabel: string;
  go: string;
  examples: string;
  suggestions: { text: string; name: string; nights: number }[];
};

const day = (from: string, nights: number) => {
  const d = new Date(`${from}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + nights);
  return d.toISOString().slice(0, 10);
};

/**
 * The second question of the home page: a trip to prepare, said as a sentence — its name, from when to when. Sent, it opens the
 * traveller's trips with the new trip filled in (`trips/?name=…&from=…&to=…`), where it is created once the person is signed in.
 * An example names the trip and its length, from the first day already chosen, or else asks for it.
 */
export function AskTrip({ copy, today, base = '' }: { copy: AskTripCopy; today: string; base?: string }) {
  const submit = (e: Event) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    goTo(
      'trips',
      {
        name: String(f.get('name') || '').trim(),
        from: String(f.get('from') || ''),
        to: String(f.get('to') || ''),
      },
      base,
    );
  };
  const suggest = (s: AskTripCopy['suggestions'][number]) => {
    const form = document.getElementById('ask-trip') as HTMLFormElement;
    const field = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
    field('name').value = s.name;
    if (field('from').value) field('to').value = day(field('from').value, s.nights);
    (field('from').value ? field('name') : field('from')).focus();
  };
  return (
    <>
      <form class="ask ask-fields" id="ask-trip" aria-label={copy.form} onSubmit={submit}>
        <p class="ask-sentence">
          {copy.lead}{' '}
          <input
            class="blank-field wide"
            name="name"
            required
            maxLength={120}
            aria-label={copy.name}
            placeholder={copy.named}
          />{' '}
          {copy.from}{' '}
          <input class="blank-field" type="date" name="from" required min={today} aria-label={copy.fromLabel} />{' '}
          {copy.to} <input class="blank-field" type="date" name="to" required min={today} aria-label={copy.toLabel} />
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
