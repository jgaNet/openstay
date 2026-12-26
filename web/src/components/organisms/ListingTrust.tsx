import { useEffect, useRef, useState } from 'preact/hooks';

import { LinkedWords } from '@web/components/atoms/LinkedWords';
import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useSaidCommand } from '@web/hooks/useSaidCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

/** The sign-in page, coming back here once signed in (the site's former listing.js). */
export function toLoginBack() {
  const next = location.pathname + location.search + location.hash;
  location.href = '../login/' + (S().keep ? S().keep + '&' : '?') + 'next=' + encodeURIComponent(next);
}

/**
 * Why one can book in confidence (`#trust`, the site's former listing.js): the signals the API has — the payment held, the contact details
 * hidden, the verification, the reviews, the host's rating, the trader and its mediator, the town's registration — and what Akoste
 * never does; a way to write to the host, and to report the listing.
 */
export function ListingTrust({ listing: l, id }: { listing: any; id: string }) {
  const T = words();
  const [host, setHost] = useState<{ status: number; data: any } | null>(null);
  useEffect(() => {
    S()
      .call<any>('/hosts/' + encodeURIComponent(l.hostId) + '/rating')
      .then(setHost, () => setHost({ status: 0, data: null }));
  }, [l.hostId]);
  if (!host) return <section class="auth-card trust" id="trust" />;
  const day = (iso: string) => S().day(iso, T.locale);
  const hostRating =
    host.status === 200 && host.data && host.data.count
      ? T.trust.hostRated
          .replace('{rating}', host.data.overall.toLocaleString(T.locale, { maximumFractionDigits: 1 }))
          .replace('{count}', host.data.count)
      : T.trust.hostNew;
  const mediator =
    l.trader && l.trader.mediator && /^https:\/\//.test(l.trader.mediator.website) ? l.trader.mediator : null;
  const items: { ok: boolean; text: any }[] = [
    { ok: true, text: T.trust.held },
    { ok: true, text: T.trust.hidden },
    {
      ok: !!l.verified,
      text: l.verified
        ? T.trust.verified.replace('{when}', l.verifiedAt ? day(l.verifiedAt.slice(0, 10)) : '')
        : T.trust.notVerified,
    },
    {
      ok: !!(l.rating && l.rating.count),
      text: l.rating && l.rating.count ? T.trust.reviewed.replace('{count}', l.rating.count) : T.trust.noReviews,
    },
    { ok: host.status === 200 && host.data && host.data.count > 0, text: hostRating },
    {
      ok: !!l.trader,
      text: l.trader
        ? T.trust.trader
            .replace('{name}', () => l.trader.legalName)
            .replace('{number}', () => l.trader.registrationNumber)
        : T.trust.privateHost,
    },
    // The consumer mediator a professional host names (terms, article 6.9): a link to its own site, in a new tab.
    ...(mediator
      ? [
          {
            ok: true,
            text: (
              <LinkedWords
                text={T.trust.mediator}
                values={{
                  name: mediator.name,
                  website: (
                    <a href={mediator.website} target="_blank" rel="noopener">
                      {mediator.website}
                    </a>
                  ),
                }}
              />
            ),
          },
        ]
      : []),
    ...(l.registrationNumber
      ? [{ ok: true, text: T.trust.registered.replace('{number}', () => l.registrationNumber) }]
      : []),
    { ok: true, text: T.trust.claim },
  ];
  const contact = `../messages/?listing=${encodeURIComponent(l.id || id)}${S().keep ? '&' + S().keep.slice(1) : ''}`;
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
      {S().demo ? null : (
        <div class="contact-host">
          <p class="muted small">{T.contactHint}</p>
          <a class="pill-btn" id="contact-host" href={contact}>
            {T.contact}
          </a>
        </div>
      )}
      <ReportForm id={id} />
    </section>
  );
}

/** Reporting the listing (POST /listings/{id}/report), signed in: its reason, and what the person adds. */
function ReportForm({ id }: { id: string }) {
  const T = words();
  const [busy, run] = useBusy();
  const command = useSaidCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const details = useRef<HTMLDetailsElement>(null);
  return (
    <details class="report" ref={details}>
      <summary>{T.trust.report}</summary>
      <form
        id="report"
        class="report-form"
        onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget as HTMLFormElement;
          void run(async () => {
            hide();
            if (S().demo) return show('notice', T.trust.demoReport);
            const auth = S().token.get();
            if (!auth) return toLoginBack();
            const F = form.elements as any;
            const body: Record<string, string> = { reason: F.reason.value };
            const said = F.details.value.trim();
            if (said) body.details = said;
            const made = await command('/listings/' + encodeURIComponent(id) + '/report', { body, auth });
            if (!made) return;
            show('ok', T.trust.reported);
            if (details.current) details.current.open = false;
          });
        }}
      >
        <div class="field">
          <label for="report-reason">{T.trust.reason}</label>
          <select id="report-reason" name="reason">
            {Object.entries(T.trust.reasons as Record<string, string>).map(([k, v]) => (
              <option value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div class="field">
          <label for="report-details">{T.trust.details}</label>
          <textarea id="report-details" name="details" rows={3} maxLength={1000} />
        </div>
        <Button class="pill-btn" type="submit" busy={busy}>
          {T.trust.send}
        </Button>
      </form>
    </details>
  );
}
