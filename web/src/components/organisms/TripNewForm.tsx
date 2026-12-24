import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { useAlert } from '@web/stores/alert';

export type TripNewFormCopy = { title: string; name: string; from: string; to: string; submit: string };

/** A new trip (POST /trips): a name and its dates; made, it opens (#<id>). */
export function TripNewForm({ auth, copy }: { auth: string | null; copy: TripNewFormCopy }) {
  const [busy, run] = useBusy();
  const command = useCommand();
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
      location.hash = (outcome.result as { id: string }).id;
    });
  };
  return (
    <form id="new-trip" class="auth-card trip-form" aria-labelledby="new-trip-title" onSubmit={submit}>
      <h2 id="new-trip-title">{copy.title}</h2>{' '}
      <div class="field">
        <label for="trip-name">{copy.name}</label>
        <input type="text" id="trip-name" name="name" required maxLength={120} />
      </div>{' '}
      <div class="trip-row">
        <div class="field">
          <label for="trip-from">{copy.from}</label>
          <input type="date" id="trip-from" name="from" required />
        </div>{' '}
        <div class="field">
          <label for="trip-to">{copy.to}</label>
          <input type="date" id="trip-to" name="to" required />
        </div>
      </div>{' '}
      <Button type="submit" class="pill-btn primary" busy={busy}>
        {copy.submit}
      </Button>
    </form>
  );
}
