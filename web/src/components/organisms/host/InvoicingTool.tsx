import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

type Details = {
  declared?: boolean;
  name?: string | null;
  address?: string | null;
  registrationNumber?: string | null;
  vatNumber?: string | null;
  vatMention?: string | null;
};
type Issued = {
  bookingId: string;
  number: string;
  kind: string;
  billedTo: { name: string };
  total: number;
  currency: string;
  issuedAt: string;
};

/** A field of the invoicing details: a line of text, its label above it. */
function Field({
  name,
  value,
  label,
  ...extra
}: { name: string; value?: string | null; label: string } & Record<string, unknown>) {
  return (
    <div class="field">
      <label for={`invoicing-${name}`}>{label}</label>
      <input id={`invoicing-${name}`} type="text" name={name} defaultValue={value || ''} {...extra} />
    </div>
  );
}

/**
 * A host's invoicing (ADR 149): the details their invoices are issued under (GET and PUT /hosts/me/invoicing-details), and the
 * invoices and credit notes issued in their name (GET /hosts/me/invoices). An invoice a traveller asked for waits for the
 * details, and is issued once they are given. Only a host has invoicing details: any other account is not shown the section.
 */
export function InvoicingTool({ auth }: { auth: string }) {
  const T = words();
  const I = T.invoicing;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [saving, run] = useBusy();
  const [read, setRead] = useState<{ d: Details; documents: Issued[]; at: number } | null>(null);
  const box = useRef<HTMLElement>(null);
  const scrolled = useRef(false);

  const load = useCallback(async () => {
    const [details, issued] = await Promise.all([
      S().call<Details>('/hosts/me/invoicing-details', { auth }),
      S().call<Issued[]>('/hosts/me/invoices', { auth }),
    ]);
    if (details.status !== 200 || !details.data) return;
    const d = details.data;
    setRead(before => ({
      d,
      documents: issued.status === 200 && Array.isArray(issued.data) ? issued.data : [],
      at: (before?.at ?? 0) + 1,
    }));
  }, [auth]);
  useEffect(() => {
    load().catch(() => null);
  }, [load]);
  useEffect(() => {
    if (read && location.hash === '#invoicing' && !scrolled.current) {
      scrolled.current = true;
      box.current?.scrollIntoView();
    }
  }, [read]);

  const submit = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value;
    void run(async () => {
      hide();
      const body: Record<string, string> = { name: value('name'), address: value('address') };
      for (const key of ['registrationNumber', 'vatNumber', 'vatMention']) {
        if (value(key).trim()) body[key] = value(key).trim();
      }
      const made = await command('/hosts/me/invoicing-details', { method: 'PUT', body, auth });
      if (!made) return;
      show('ok', I.saved);
      void load();
    });
  };

  const keep = S().keep ? '&' + S().keep.slice(1) : '';
  return (
    <section class="auth-card" id="invoicing" ref={box} hidden={!read}>
      {read && (
        <>
          <h2>{I.title}</h2>
          <p class="muted">{I.intro}</p>
          {!read.d.declared && <p class="alert notice">{I.none}</p>}
          <form id="invoicing-form" class="invoice-form" key={read.at} onSubmit={submit}>
            <Field
              name="name"
              value={read.d.name}
              label={I.name}
              required
              maxLength={120}
              autocomplete="organization"
            />
            <div class="field">
              <label for="invoicing-address">{I.address}</label>
              <textarea
                id="invoicing-address"
                name="address"
                required
                maxLength={400}
                rows={3}
                autocomplete="street-address"
                defaultValue={read.d.address || ''}
              />
            </div>
            <Field name="registrationNumber" value={read.d.registrationNumber} label={I.registration} maxLength={40} />
            <Field name="vatNumber" value={read.d.vatNumber} label={I.vatNumber} maxLength={40} />
            <Field name="vatMention" value={read.d.vatMention} label={I.vatMention} maxLength={200} />
            <p class="muted small">{I.note}</p>
            <Button class="pill-btn primary" type="submit" busy={saving}>
              {I.save}
            </Button>
          </form>
          <h3>{I.issued}</h3>
          {read.documents.length ? (
            <ul class="issued-invoices">
              {read.documents.map((x, i) => (
                <li key={i}>
                  <a href={`../invoice/?booking=${encodeURIComponent(x.bookingId)}${keep}`}>
                    <span class="tabular">{x.number}</span>
                  </a>{' '}
                  · {x.kind === 'credit-note' ? I.creditNote : I.invoice} · {x.billedTo.name} ·{' '}
                  <b class="tabular">{S().money(x.total, x.currency, T.locale)}</b> ·{' '}
                  {S().day(String(x.issuedAt).slice(0, 10), T.locale)}
                </li>
              ))}
            </ul>
          ) : (
            <p class="muted">{I.noneIssued}</p>
          )}
        </>
      )}
    </section>
  );
}
