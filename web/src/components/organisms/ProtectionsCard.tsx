import { useRef } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import type { MyBooking } from '@web/lib/myBookings';
import { useAlert } from '@web/stores/alert';

/**
 * The traveller's protections on a booking (the site's former bookings.js), and the claim once the stay took place: from the arrival day on,
 * up to 14 days after the check-out (ADR 118).
 */
export function ProtectionsCard({ booking: b, auth }: { booking: MyBooking; auth: string }) {
  const T = words();
  const { show, hide } = useAlert();
  const command = useCommand();
  const [busy, run] = useBusy();
  const details = useRef<HTMLDetailsElement>(null);
  const day = (iso: string) => S().day(iso, T.locale);
  const today = new Date().toISOString().slice(0, 10);
  const p = b.payment;
  const begun = b.status === 'confirmed' && b.checkIn <= today;
  const windowEnd = new Date(new Date(b.checkOut).getTime() + 14 * 86400000).toISOString().slice(0, 10);
  const inWindow = begun && today <= windowEnd;
  const afterStay = begun && today > windowEnd;
  const items = [
    { ok: true, text: T.trust.held },
    { ok: !p || p.status !== 'declared', text: p && p.status === 'declared' ? T.trust.declared : T.trust.providerOnly },
    { ok: true, text: T.trust.hidden },
    {
      ok: true,
      text: String(inWindow ? T.trust.claimOpen : afterStay ? T.trust.claimClosed : T.trust.claimLater).replace(
        '{until}',
        day(windowEnd),
      ),
    },
  ];
  return (
    <section class="auth-card trust" id="trust">
      <h3>{T.trust.title}</h3>
      <ul class="trust-list">
        {items.map((i, n) => (
          <li key={n} class={i.ok ? 'ok' : 'no'}>
            {i.text}
          </li>
        ))}
      </ul>
      <p class="alert notice trust-rule">{T.trust.never}</p>
      <p class="muted small">
        <a href={`../listing/${S().keep}#${encodeURIComponent(b.listingId)}`}>{T.trust.reportListing}</a>
      </p>
      {inWindow && (
        <details class="report" ref={details}>
          <summary>{T.trust.claim}</summary>
          <form
            id="claim"
            class="report-form"
            onSubmit={e => {
              e.preventDefault();
              const form = e.currentTarget;
              const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
              void run(async () => {
                hide();
                const amount = Math.round(Number(field('amount').value) * 100);
                const made = await command('/bookings/' + encodeURIComponent(b.id) + '/claims', {
                  body: { amount, description: field('description').value.trim() },
                  auth,
                });
                if (!made) return;
                show('ok', T.trust.claimSent);
                if (details.current) details.current.open = false;
              });
            }}
          >
            <div class="field">
              <label for="claim-amount">{T.trust.claimAmount}</label>
              <input id="claim-amount" name="amount" type="number" min="0" step="0.01" required />
            </div>
            <div class="field">
              <label for="claim-text">{T.trust.claimText}</label>
              <textarea id="claim-text" name="description" rows={4} required />
            </div>
            <Button class="pill-btn" type="submit" busy={busy}>
              {T.trust.claimSend}
            </Button>
          </form>
        </details>
      )}
    </section>
  );
}
