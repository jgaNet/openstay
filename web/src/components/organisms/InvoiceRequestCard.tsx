import { useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words, type Outcome } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

type BilledTo = { kind: string; name: string; address: string; vatNumber?: string };
type Invoice = {
  status: string;
  number: string;
  billedTo: BilledTo;
  creditNotes?: { status: string; creditedNumber?: string }[];
};
type Read = { kind: 'hidden' } | { kind: 'none' } | { kind: 'read'; inv: Invoice };

/** The form for whom an invoice is addressed to, its fields named by `prefix`, filled with `to` when there is one. */
function AddresseeForm({
  prefix,
  to,
  submit,
  final,
  send,
}: {
  prefix: string;
  to: BilledTo | null;
  submit: string;
  final?: string;
  send: (billedTo: BilledTo) => Promise<unknown>;
}) {
  const I = words().invoice;
  const [busy, run] = useBusy();
  const company = to?.kind === 'company';
  return (
    <form
      id={`${prefix}-form`}
      class="invoice-form"
      onSubmit={e => {
        e.preventDefault();
        const form = e.currentTarget;
        const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
        void run(async () => {
          const billedTo: BilledTo = {
            kind: (form.elements.namedItem('kind') as RadioNodeList).value,
            name: field('name').value,
            address: field('address').value,
          };
          if (field('vatNumber').value.trim()) billedTo.vatNumber = field('vatNumber').value.trim();
          await send(billedTo);
        });
      }}
    >
      <fieldset class="field">
        <legend>{I.to}</legend>
        <label>
          <input type="radio" name="kind" value="person" defaultChecked={!company} /> {I.person}
        </label>
        <label>
          <input type="radio" name="kind" value="company" defaultChecked={company} /> {I.company}
        </label>
      </fieldset>
      <div class="field">
        <label for={`${prefix}-name`}>{I.name}</label>
        <input
          id={`${prefix}-name`}
          type="text"
          name="name"
          required
          maxLength={120}
          autocomplete="name"
          defaultValue={to?.name || ''}
        />
      </div>
      <div class="field">
        <label for={`${prefix}-address`}>{I.address}</label>
        <textarea
          id={`${prefix}-address`}
          name="address"
          required
          maxLength={400}
          rows={3}
          autocomplete="street-address"
          defaultValue={to?.address || ''}
        />
      </div>
      <div class="field">
        <label for={`${prefix}-vat`}>{I.vat}</label>
        <input id={`${prefix}-vat`} type="text" name="vatNumber" maxLength={40} defaultValue={to?.vatNumber || ''} />
        <span class="hint">{I.vatHint}</span>
      </div>
      {final && <p class="muted small">{final}</p>}
      <Button class="pill-btn primary" type="submit" busy={busy}>
        {submit}
      </Button>
    </form>
  );
}

/**
 * The invoice of a paid stay (ADR 149, the site's former bookings.js): asked for once, addressed to whom the traveller says; corrected later,
 * in place while it waits for the host, by a credit note and a new invoice once issued. Read on its own printable page.
 */
export function InvoiceRequestCard({ bookingId, auth }: { bookingId: string; auth: string }) {
  const [read, setRead] = useState<Read>({ kind: 'hidden' });
  const [reads, setReads] = useState(0);
  const { show, hide } = useAlert();
  const command = useCommand();
  const path = '/bookings/' + encodeURIComponent(bookingId);
  useEffect(() => {
    S()
      .call<Invoice>(path + '/invoice', { auth })
      .then(r => {
        if (r.status === 200 && r.data) setRead({ kind: 'read', inv: r.data });
        else if (r.status === 404) setRead({ kind: 'none' });
      })
      .catch(() => null);
  }, [reads]);
  const I = words().invoice;
  const keep = S().keep;
  const send = (to: string, done: (made: Outcome) => string) => async (billedTo: BilledTo) => {
    hide();
    const made = await command(path + to, { body: { billedTo }, auth });
    if (!made) return;
    show('ok', done(made));
    setReads(n => n + 1);
  };
  const result = (made: Outcome) => made.result as { status?: string; number?: string } | undefined;
  if (read.kind === 'hidden') return <section class="auth-card" id="invoice" hidden />;
  if (read.kind === 'none')
    return (
      <section class="auth-card" id="invoice">
        <h3>{I.title}</h3>
        <p class="muted">{I.intro}</p>
        <AddresseeForm
          key={reads}
          prefix="invoice"
          to={null}
          submit={I.ask}
          final={I.final}
          send={send('/invoice', made => (result(made)?.status === 'issued' ? I.doneIssued : I.doneAwaiting))}
        />
      </section>
    );
  const inv = read.inv;
  // The refunds credited against the invoice that stands, not the notes that cancelled the ones it replaced.
  const notes = (inv.creditNotes || []).filter(n => n.status === 'issued' && n.creditedNumber === inv.number).length;
  const page = `../invoice/?booking=${encodeURIComponent(bookingId)}${keep ? '&' + keep.slice(1) : ''}`;
  return (
    <section class="auth-card" id="invoice">
      <h3>{I.title}</h3>
      {inv.status === 'issued' ? (
        <>
          <p>
            {String(I.issued).replace('{number}', inv.number)}
            {notes ? ' ' + String(I.notes).replace('{n}', String(notes)) : ''}
          </p>
          <div class="actions">
            <a class="pill-btn primary" href={page}>
              {I.see}
            </a>
          </div>
        </>
      ) : (
        <p>{I.awaiting}</p>
      )}
      <details class="invoice-correct" key={reads}>
        <summary>{I.correct}</summary>
        <p class="muted small">
          {inv.status === 'issued' ? String(I.correctIssued).replace('{number}', inv.number) : I.correctAwaiting}
        </p>
        <AddresseeForm
          key={reads}
          prefix="correction"
          to={inv.billedTo}
          submit={I.correctAsk}
          send={send('/invoice/correction', made =>
            result(made)?.status === 'issued'
              ? String(I.doneCorrected).replace('{number}', result(made)?.number ?? '')
              : I.doneReaddressed,
          )}
        />
      </details>
    </section>
  );
}
