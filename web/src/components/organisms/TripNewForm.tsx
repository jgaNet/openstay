import { useEffect, useRef } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

export type TripNewFormCopy = { title: string; name: string; from: string; to: string; submit: string };
export type TripDraft = { name: string; from: string; to: string };

/**
 * A new trip (POST /trips): a name and its dates; made, it opens (#<id>). A trip said on the home page comes filled in (`draft`):
 * the form is shown and its button focused, and the person creates it. The trip made opens on its first step, its first stage.
 */
export function TripNewForm({
  auth,
  copy,
  draft,
}: {
  auth: string | null;
  copy: TripNewFormCopy;
  draft?: TripDraft | null;
}) {
  const [busy, run] = useBusy();
  const command = useCommand();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!draft || !form.current) return;
    form.current.scrollIntoView({ block: 'center' });
    form.current
      .querySelector<HTMLElement>(draft.name && draft.from && draft.to ? '[type="submit"]' : '#trip-name')
      ?.focus();
  }, [draft]);
  const submit = (e: Event) => {
    e.preventDefault();
    useAlert.getState().hide();
    if (!auth) return;
    const form = e.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    void run(async () => {
      const outcome = await command('/trips', {
        body: { name: String(f.get('name') || ''), from: String(f.get('from') || ''), to: String(f.get('to') || '') },
        auth,
      });
      if (!outcome) return;
      form.reset();
      const id = (outcome.result as { id: string }).id;
      useTrip.setState({ fresh: id });
      location.hash = id;
    });
  };
  return (
    <form id="new-trip" ref={form} class="auth-card trip-form" aria-labelledby="new-trip-title" onSubmit={submit}>
      <h2 id="new-trip-title">{copy.title}</h2>{' '}
      <div class="field">
        <label for="trip-name">{copy.name}</label>
        <input type="text" id="trip-name" name="name" required maxLength={120} defaultValue={draft?.name} />
      </div>{' '}
      <div class="trip-row">
        <div class="field">
          <label for="trip-from">{copy.from}</label>
          <input type="date" id="trip-from" name="from" required defaultValue={draft?.from} />
        </div>{' '}
        <div class="field">
          <label for="trip-to">{copy.to}</label>
          <input type="date" id="trip-to" name="to" required defaultValue={draft?.to} />
        </div>
      </div>{' '}
      <Button type="submit" class="pill-btn primary" busy={busy}>
        {copy.submit}
      </Button>
    </form>
  );
}
