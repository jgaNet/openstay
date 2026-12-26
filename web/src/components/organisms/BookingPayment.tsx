import { useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { BusyButton } from '@web/components/molecules/BusyButton';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import type { MyBooking } from '@web/lib/myBookings';
import { useAlert } from '@web/stores/alert';
import { useMyBookings } from '@web/stores/myBookings';

type Instructions = { iban: string; holder: string; reference: string; changedRecently?: boolean };
type Transfer = { kind: 'none' } | { kind: 'notOffered' } | { kind: 'read'; i: Instructions };

/** The direct transfer of a payment due (the site's former bookings.js): the host's instructions, and the proof sent as bytes. */
function TransferSlot({ bookingId, auth, read }: { bookingId: string; auth: string; read: boolean }) {
  const [t, setTransfer] = useState<Transfer>({ kind: 'none' });
  const { show, hide } = useAlert();
  const command = useCommand();
  const [busy, run] = useBusy();
  const path = '/bookings/' + encodeURIComponent(bookingId);
  useEffect(() => {
    if (!read) return;
    S()
      .call<Instructions & { error?: string }>(path + '/payment-instructions', { auth })
      .then(r => {
        // Not offered on this listing (ADR 107): said in one line, without why; the payment goes through the provider.
        if (r.status === 403 && r.data && r.data.error === 'DirectTransferNotOffered')
          return setTransfer({ kind: 'notOffered' });
        if (r.status === 200 && r.data) setTransfer({ kind: 'read', i: r.data });
      })
      .catch(() => null);
  }, []);
  const T = words();
  return (
    <div id="transfer">
      {t.kind === 'notOffered' && <p class="muted small transfer-note">{T.transferNotOffered}</p>}
      {t.kind === 'read' && (
        <details class="transfer">
          <summary>{T.transferTitle}</summary>
          <p class="muted">{T.transferText}</p>
          <dl class="kv">
            <dt>IBAN</dt>
            <dd class="tabular">{t.i.iban}</dd>
            <dt>{T.holder}</dt>
            <dd>{t.i.holder}</dd>
            <dt>{T.reference}</dt>
            <dd class="tabular">{t.i.reference}</dd>
          </dl>
          {t.i.changedRecently && <p class="alert notice">{T.changedRecently}</p>}
          <form
            id="proof"
            class="inline"
            onSubmit={e => {
              e.preventDefault();
              const file = (e.currentTarget.querySelector('#proof-file') as HTMLInputElement).files?.[0];
              if (!file) return;
              void run(async () => {
                hide();
                if (file.size > 5242880) return show('error', T.errors?.InvalidTransferProofSize);
                const bytes = await file.arrayBuffer();
                const made = await command(path + '/transfer-proof?name=' + encodeURIComponent(file.name), {
                  raw: bytes,
                  auth,
                });
                if (!made) return;
                show('ok', T.proofSent);
                useMyBookings.getState().read();
              });
            }}
          >
            <div class="field">
              <label for="proof-file">{T.proofLabel}</label>
              <input id="proof-file" type="file" accept="application/pdf,image/jpeg,image/png" required />
              <span class="hint">{T.proofHint}</span>
            </div>
            <Button class="pill-btn" type="submit" busy={busy}>
              {T.sendProof}
            </Button>
          </form>
        </details>
      )}
    </div>
  );
}

/** The payment of a booking (the site's former bookings.js): what is owed and until when, paid on the provider's page, or why nothing is. */
export function BookingPayment({ booking: b, auth, offline }: { booking: MyBooking; auth: string; offline: boolean }) {
  const T = words();
  const { show, hide } = useAlert();
  const command = useCommand();
  const when = (iso: string) => S().when(iso, T.locale);
  const money = (c: number) => S().money(c, b.currency, T.locale);
  const p = b.payment;
  const refresh = () => !offline && useMyBookings.getState().read();
  const iPaid = (label: string) => (
    <Button class="pill-btn" id="refresh" onClick={refresh}>
      {label}
    </Button>
  );
  const body = () => {
    if (b.status === 'requested')
      return (
        <p>
          {T.requested}
          {b.expiresAt ? ' ' + String(T.until).replace('{when}', when(b.expiresAt)) : ''}
        </p>
      );
    if (b.status === 'declined' || b.status === 'expired' || b.status === 'withdrawn' || b.status === 'lapsed')
      return <p>{T.closed[b.status]}</p>;
    if (b.status === 'cancelled') {
      const c = b.cancellation;
      return (
        <>
          <p>
            {T.cancelledBy[c ? c.by : 'traveller']} {c ? when(c.at) : ''}.
          </p>
          {b.refund && <p>{String(T.refund[b.refund.status]).replace('{amount}', money(b.refund.amount))}</p>}
        </>
      );
    }
    // A free stay owes nothing: nobody pays it, and its arrival is given as a paid stay's is (the free-hosting storm).
    if (b.total === 0 && b.status === 'confirmed') return <p>{T.nothingToPay}</p>;
    if (!p) return null;
    const due = p.dueBy ? <p class="muted">{String(T.dueBy).replace('{when}', when(p.dueBy))}</p> : null;
    const transfer = p.transfer ? (
      <p class="muted">
        {T.transfer[p.transfer.status]} ({p.transfer.proof.name}, {when(p.transfer.at)})
      </p>
    ) : null;
    let block = null;
    if (p.status === 'due')
      block = (
        <>
          {due}
          <div class="actions">
            <BusyButton
              class="pill-btn primary"
              id="pay"
              work={async () => {
                if (offline) return;
                hide();
                const made = await command('/bookings/' + encodeURIComponent(b.id) + '/pay', { body: {}, auth });
                if (!made) return;
                const offer = (made.result || {}) as { actionUrl?: string; payUrl?: string };
                const url = S().followable(offer.actionUrl || offer.payUrl);
                if (url) {
                  show('ok', T.goingToPay);
                  location.href = url;
                } else show('notice', T.noPayPage);
              }}
            >
              {T.payOnline}
            </BusyButton>
            {iPaid(T.iPaid)}
          </div>
          <TransferSlot bookingId={b.id} auth={auth} read={!offline && !p.transfer} />
        </>
      );
    else if (p.status === 'requires_action')
      block = (
        <>
          {due}
          <p>{T.requiresAction}</p>
          <div class="actions">
            <a class="pill-btn primary" href={S().followable(p.actionUrl) || '#'}>
              {T.resume}
            </a>
            {iPaid(T.iPaid)}
          </div>
        </>
      );
    else if (p.status === 'pending')
      block = (
        <>
          {due}
          <p>{T.pending}</p>
          <div class="actions">{iPaid(T.refresh)}</div>
        </>
      );
    else if (p.status === 'paid')
      block = (
        <>
          <p>
            {T.paid}
            {p.fee ? ' ' + String(T.fee).replace('{fee}', money(p.fee)) : ''}
          </p>
          {p.refunded ? <p>{String(T.refunded).replace('{amount}', money(p.refunded))}</p> : null}
          {p.disputed && <p class="alert notice">{T.disputed}</p>}
        </>
      );
    else if (p.status === 'declared') block = <p>{T.declared}</p>;
    return (
      <>
        {block}
        {transfer}
      </>
    );
  };
  return (
    <section class="auth-card" id="pay-card">
      <h3>{T.paymentTitle}</h3>
      {body()}
    </section>
  );
}
