import { useEffect, useRef } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

export type TripNewFormCopy = { title: string; name: string; from: string; to: string; submit: string; close?: string };
export type TripDraft = { name: string; from: string; to: string };

/**
 * A new trip (POST /trips): a name and its dates; made, it opens (#<id>). A trip said on the home page comes filled in (`draft`):
 * the form is shown and its button focused, and the person creates it. The trip made opens on its first step, its first stage.
 */
export function TripNewForm({
  auth,
  copy,
  draft,
  onClose,
}: {
  auth: string | null;
  copy: TripNewFormCopy;
  draft?: TripDraft | null;
  /** In a sheet (TripNewSheet): the form has no card of its own, a button closes it, and the sheet focuses its draft. */
  onClose?: () => void;
}) {
  const [busy, run] = useBusy();
  const command = useCommand();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!draft || !form.current || onClose) return;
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
      onClose?.();
      const id = (outcome.result as { id: string }).id;
      useTrip.setState({ fresh: id });
      location.hash = id;
    });
  };
  return (
    <form
      id="new-trip"
      ref={form}
      class={onClose ? 'trip-form' : 'auth-card trip-form'}
      aria-labelledby="new-trip-title"
      onSubmit={submit}
    >
      {onClose ? (
        <div class="trip-sheet-head">
          <h2 id="new-trip-title">{copy.title}</h2>
          <button type="button" class="link-btn" data-action="close-new-trip" onClick={onClose}>
            {copy.close}
          </button>
        </div>
      ) : (
        <h2 id="new-trip-title">{copy.title}</h2>
      )}{' '}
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

/**
 * A new trip from the list (Préparer): a « + » at the bottom right opens the form in a sheet, as the other « + » of the trips do;
 * a trip said on the home page opens it at once, filled in, its button focused.
 */
export function TripNewSheet({
  auth,
  copy,
  draft,
  add,
}: {
  auth: string | null;
  copy: TripNewFormCopy;
  draft?: TripDraft | null;
  add: string;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const close = () => sheet.current?.close();
  useEffect(() => {
    const box = sheet.current;
    if (!draft || !box) return;
    box.showModal();
    box.querySelector<HTMLElement>(draft.name && draft.from && draft.to ? '[type="submit"]' : '#trip-name')?.focus();
  }, [draft]);
  return (
    <>
      <button
        type="button"
        class="trip-fab"
        data-action="new-trip"
        aria-haspopup="dialog"
        onClick={() => {
          useAlert.getState().hide();
          sheet.current?.showModal();
        }}
      >
        + {add}
      </button>{' '}
      <dialog
        ref={sheet}
        class="trip-sheet"
        aria-labelledby="new-trip-title"
        onClick={e => e.target === sheet.current && close()}
      >
        <div class="trip-sheet-body">
          <TripNewForm auth={auth} copy={copy} draft={draft} onClose={close} />
        </div>
      </dialog>
    </>
  );
}
