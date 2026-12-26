import { useEffect, useRef, useState } from 'preact/hooks';

import { LinkedWords } from '@web/components/atoms/LinkedWords';
import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useSaidCommand } from '@web/hooks/useSaidCommand';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

/** The sign-in page, coming back here once signed in (the site's former listing.js). */
export function toLoginBack() {
  const next = location.pathname + location.search + location.hash;
  location.href = '../login/' + (S().keep ? S().keep + '&' : '?') + 'next=' + encodeURIComponent(next);
}

/** The block in a few lines: its guarantees in a few words, the listing's signals as tags, everything else behind « En savoir plus ». */
const SHORT = {
  fr: {
    held: 'Paiement gardé jusqu’au séjour',
    hidden: 'Coordonnées masquées',
    claim: 'Réclamation 14 jours',
    never: 'Ne payez jamais hors d’Akoste.',
    signals: 'Cette annonce',
    verified: 'Vérifiée le {when}',
    notVerified: 'Pas encore vérifiée',
    reviewed: '{count} avis',
    noReviews: 'Pas encore d’avis',
    hostRated: 'Hôte noté {rating} ({count} avis)',
    hostNew: 'Hôte sans avis',
    privateHost: 'Hôte particulier',
    registered: 'Enregistrée : {number}',
    more: 'En savoir plus',
  },
  en: {
    held: 'Payment held until the stay',
    hidden: 'Contact details hidden',
    claim: '14-day claims',
    never: 'Never pay outside Akoste.',
    signals: 'This listing',
    verified: 'Verified on {when}',
    notVerified: 'Not verified yet',
    reviewed: '{count} reviews',
    noReviews: 'No reviews yet',
    hostRated: 'Host rated {rating} ({count} reviews)',
    hostNew: 'Host without reviews',
    privateHost: 'Private host',
    registered: 'Registered: {number}',
    more: 'Learn more',
  },
};

/**
 * Why one can book in confidence (`#trust`, the site's former listing.js): the signals the API has — the payment held, the contact details
 * hidden, the verification, the reviews, the host's rating, the trader and its mediator, the town's registration — and what Akoste
 * never does; a way to write to the host, and to report the listing. Short on a phone: the three guarantees in a few words on one
 * line, the listing's signals as tags, the rule in a sentence; the whole sentences, the mediator and the report behind « En savoir plus ».
 */
export function ListingTrust({ listing: l, id }: { listing: any; id: string }) {
  const T = words();
  const C = SHORT[lang()];
  const [host, setHost] = useState<{ status: number; data: any } | null>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    S()
      .call<any>('/hosts/' + encodeURIComponent(l.hostId) + '/rating')
      .then(setHost, () => setHost({ status: 0, data: null }));
  }, [l.hostId]);
  if (!host) return <section class="auth-card trust" id="trust" />;
  const day = (iso: string) => S().day(iso, T.locale);
  const hostRated = host.status === 200 && host.data && host.data.count > 0;
  const mediator =
    l.trader && l.trader.mediator && /^https:\/\//.test(l.trader.mediator.website) ? l.trader.mediator : null;
  const signals: { ok: boolean; text: string }[] = [
    {
      ok: !!l.verified,
      text: l.verified
        ? C.verified.replace('{when}', l.verifiedAt ? day(l.verifiedAt.slice(0, 10)) : '')
        : C.notVerified,
    },
    {
      ok: !!(l.rating && l.rating.count),
      text: l.rating && l.rating.count ? C.reviewed.replace('{count}', l.rating.count) : C.noReviews,
    },
    {
      ok: hostRated,
      text: hostRated
        ? C.hostRated
            .replace('{rating}', host.data.overall.toLocaleString(T.locale, { maximumFractionDigits: 1 }))
            .replace('{count}', host.data.count)
        : C.hostNew,
    },
    {
      ok: !!l.trader,
      text: l.trader
        ? T.trust.trader
            .replace('{name}', () => l.trader.legalName)
            .replace('{number}', () => l.trader.registrationNumber)
        : C.privateHost,
    },
    ...(l.registrationNumber ? [{ ok: true, text: C.registered.replace('{number}', () => l.registrationNumber) }] : []),
  ];
  const contact = `../messages/?listing=${encodeURIComponent(l.id || id)}${S().keep ? '&' + S().keep.slice(1) : ''}`;
  return (
    <section class="auth-card trust" id="trust">
      <h3 class="trust-title">
        <Icon name="shield" />
        {T.trust.title}
      </h3>
      <ul class="trust-short">
        <li>
          <Icon name="lock" />
          <span>{C.held}</span>
        </li>
        <li>
          <Icon name="hidden" />
          <span>{C.hidden}</span>
        </li>
        <li>
          <Icon name="claim" />
          <span>{C.claim}</span>
        </li>
      </ul>
      <ul class="trust-signals" aria-label={C.signals}>
        {signals.map((i, n) => (
          <li key={n} class={i.ok ? 'ok' : 'no'}>
            {i.text}
          </li>
        ))}
      </ul>
      <p class="trust-never">
        <Icon name="warn" />
        <span>{C.never}</span>
      </p>
      <div class="trust-actions">
        {S().demo ? null : (
          <a class="pill-btn trust-contact" id="contact-host" href={contact}>
            {T.contact}
          </a>
        )}
        <button
          type="button"
          class="linkbtn trust-more-btn"
          id="trust-more-btn"
          aria-expanded={more ? 'true' : 'false'}
          aria-controls="trust-more"
          onClick={() => setMore(!more)}
        >
          {C.more}
        </button>
      </div>
      <div class="trust-more" id="trust-more" hidden={!more}>
        <ul class="trust-list">
          <li class="ok">{T.trust.held}</li>
          <li class="ok">{T.trust.hidden}</li>
          <li class="ok">{T.trust.claim}</li>
          {/* The consumer mediator a professional host names (terms, article 6.9): a link to its own site, in a new tab. */}
          {mediator && (
            <li class="ok">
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
            </li>
          )}
        </ul>
        <p class="alert notice trust-rule">{T.trust.never}</p>
        {S().demo ? null : <p class="muted small">{T.contactHint}</p>}
        <ReportForm id={id} />
      </div>
    </section>
  );
}

/** The block's small pictures, drawn as lines in the text's colour, never read aloud. */
function Icon({ name }: { name: 'shield' | 'lock' | 'hidden' | 'claim' | 'warn' }) {
  const paths = {
    shield: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3zm-3.5 9l2.5 2.5 4.5-5',
    lock: 'M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z M12 15v2',
    hidden:
      'M3 3l18 18M10.6 6.1A9.8 9.8 0 0112 6c5 0 9 6 9 6a17 17 0 01-2.6 3.2M6.6 6.6C4.4 8.1 3 12 3 12s4 6 9 6c1.5 0 2.9-.4 4.1-1',
    claim: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
    warn: 'M12 4l9 16H3l9-16zM12 10v4M12 17h.01',
  };
  return (
    <svg class="trust-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={paths[name]} />
    </svg>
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
