import { useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { fill, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHost, type Listing } from '@web/stores/host';

type Body = { free: true; maxNights: number; cardRequired: boolean } | { free: false };

/**
 * Free hosting (the free-hosting storm): no price, each stay a request with an introduction, at most 1 to 14 nights
 * (PUT /listings/{id}/free-hosting); given a price again on a button.
 */
export function FreeHostingTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const F = words().freeHosting;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const patch = useHost(state => state.patch);
  const [making, runMake] = useBusy();
  const [paying, runPaid] = useBusy();
  const [drawn, redraw] = useState(0);
  const free = l.free === true;

  const send = (run: typeof runMake, body: Body) =>
    run(async () => {
      hide();
      const made = await command('/listings/' + encodeURIComponent(l.id) + '/free-hosting', {
        method: 'PUT',
        body,
        auth,
      });
      if (!made) return;
      patch(l.id, {
        free: body.free,
        freeMaxNights: body.free ? body.maxNights : null,
        freeCardRequired: body.free ? body.cardRequired : false,
        ...(body.free ? { bookingMode: 'request' } : {}),
      });
      redraw(n => n + 1);
      show('ok', body.free ? F.done : F.paidDone);
    });

  const submit = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void send(runMake, {
      free: true,
      maxNights: Number((form.elements.namedItem('maxNights') as HTMLInputElement).value),
      cardRequired: (form.elements.namedItem('cardRequired') as HTMLInputElement).checked,
    });
  };

  return (
    <details>
      <summary>
        {F.title} <span class="muted small">{free ? F.on : F.off}</span>
      </summary>
      <p class="muted small">{free ? fill(F.explainOn, { n: String(l.freeMaxNights) }) : F.explainOff}</p>
      <form class="inline" key={drawn} onSubmit={submit}>
        <div class="field">
          <label for={`free-${l.id}`}>{F.maxNights}</label>
          <input
            id={`free-${l.id}`}
            name="maxNights"
            type="number"
            min="1"
            max="14"
            step="1"
            defaultValue={String(free ? l.freeMaxNights : 3)}
          />
        </div>
        <div class="field">
          <label>
            <input type="checkbox" name="cardRequired" defaultChecked={free && Boolean(l.freeCardRequired)} />{' '}
            {F.cardRequired}
          </label>
          <p class="muted small">{F.cardNote}</p>
        </div>
        <Button class="pill-btn primary" type="submit" busy={making}>
          {free ? F.save : F.make}
        </Button>
        {free && (
          <Button class="pill-btn" data-paid="" busy={paying} onClick={() => send(runPaid, { free: false })}>
            {F.paid}
          </Button>
        )}
      </form>
    </details>
  );
}
