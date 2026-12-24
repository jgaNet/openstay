import { useEffect, useRef } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { KINDS, longDay } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { today, useAgenda } from '@web/stores/agenda';
import { useAlert } from '@web/stores/alert';

export type AgendaAddFormCopy = {
  title: string;
  what: string;
  kind: string;
  kinds: Record<(typeof KINDS)[number], string>;
  day: string;
  time: string;
  duration: string;
  where: string;
  note: string;
  link: string;
  submit: string;
};

/** Something of one's own, written by hand (POST /agenda/entries), then shown from its day on. */
export function AgendaAddForm({ copy }: { copy: AgendaAddFormCopy }) {
  const T = words();
  const command = useCommand();
  const [busy, run] = useBusy();
  const day = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (day.current) day.current.value = today();
  }, []);
  const submit = (e: Event) => {
    e.preventDefault();
    const { auth } = useAgenda.getState();
    if (!auth) return;
    useAlert.getState().hide();
    const form = e.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    const part = (name: string) => String(f.get(name) || '').trim() || null;
    const minutes = part('duration');
    const entry = {
      title: part('title') || '',
      kind: part('kind') || 'other',
      day: part('day') || '',
      time: part('time'),
      ...(minutes ? { duration: Number(minutes) } : {}),
      place: part('place') ? { name: part('place') } : null,
      note: part('note'),
      url: part('url'),
    };
    void run(async () => {
      if (!(await command('/agenda/entries', { body: entry, auth }))) return;
      form.reset();
      const agenda = useAgenda.getState();
      agenda.ask('list', entry.day < today() ? today() : entry.day);
      await agenda.load();
      useAlert
        .getState()
        .show('ok', T.added.replace('{title}', entry.title).replace('{day}', longDay(entry.day, T.locale)));
    });
  };
  return (
    <form id="add-entry" class="auth-card trip-form" aria-labelledby="add-title" onSubmit={submit}>
      <h2 id="add-title">{copy.title}</h2>{' '}
      <div class="field">
        <label for="entry-title">{copy.what}</label>
        <input type="text" id="entry-title" name="title" required maxLength={120} />
      </div>{' '}
      <div class="trip-row">
        <div class="field">
          <label for="entry-kind">{copy.kind}</label>
          <select id="entry-kind" name="kind">
            {KINDS.map(kind => (
              <option key={kind} value={kind}>
                {copy.kinds[kind]}
              </option>
            ))}
          </select>
        </div>{' '}
        <div class="field">
          <label for="entry-day">{copy.day}</label>
          <input type="date" id="entry-day" name="day" required ref={day} />
        </div>
      </div>{' '}
      <div class="trip-row">
        <div class="field">
          <label for="entry-time">{copy.time}</label>
          <input type="time" id="entry-time" name="time" />
        </div>{' '}
        <div class="field">
          <label for="entry-duration">{copy.duration}</label>
          <input type="number" id="entry-duration" name="duration" min="1" max="1440" />
        </div>
      </div>{' '}
      <div class="field">
        <label for="entry-place">{copy.where}</label>
        <input type="text" id="entry-place" name="place" maxLength={200} />
      </div>{' '}
      <div class="field">
        <label for="entry-note">{copy.note}</label>
        <input type="text" id="entry-note" name="note" maxLength={2000} />
      </div>{' '}
      <div class="field">
        <label for="entry-url">{copy.link}</label>
        <input type="url" id="entry-url" name="url" />
      </div>{' '}
      <Button type="submit" class="pill-btn primary" busy={busy}>
        {copy.submit}
      </Button>
    </form>
  );
}
