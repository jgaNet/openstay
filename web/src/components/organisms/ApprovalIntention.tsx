import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import { LedgerTable, type Line } from '@web/components/molecules/LedgerTable';
import { S, words } from '@web/lib/akoste';
import { beneficiary, day, money, type Approval } from '@web/lib/approval';

type Listing = { title: string; city: string; nightlyPrice: number; currency: string };

/**
 * What the approval is about (`#intention`), read as the person reads it: the quote of a booking, the listing of a publication or a
 * decision about a listing, the booking of a payment, a cancellation, a change, a refund, new bank details, a report, an audience,
 * an account, a feature. Anything else is named only.
 */
export function ApprovalIntention({ approval: a, auth }: { approval: Approval; auth: string }) {
  const T = words();
  const [shown, setShown] = useState<ComponentChildren>(<p class="muted">{T.loading}</p>);

  useEffect(() => {
    let gone = false;
    const kind = T.kinds[a.operation];
    const id = encodeURIComponent(a.intentionId);
    const keep = S().keep;
    const titleOf = async (listingId: string): Promise<Listing | null> => {
      const l = await S().call<Listing>('/listings/' + encodeURIComponent(listingId), { auth });
      return l.status === 200 ? l.data : null;
    };
    const get = async <D,>(path: string): Promise<D> => {
      const r = await S().call<D>(path, { auth });
      if (r.status !== 200 || !r.data) throw new Error();
      return r.data;
    };
    const read = async (): Promise<ComponentChildren> => {
      if (kind === 'quote') {
        const q = await get<{
          listingId: string;
          checkIn: string;
          checkOut: string;
          guests: number;
          lines: Line[];
          total: number;
          currency: string;
          cancellationPolicy?: string;
        }>('/quotes/' + id);
        const l = await titleOf(q.listingId);
        return (
          <>
            <h2>{l ? l.title : T.aStay}</h2>
            <p class="muted">
              {l ? l.city + ' · ' : ''}
              {day(q.checkIn)} → {day(q.checkOut)} · {T.guests.replace('{n}', String(q.guests))}
            </p>
            <LedgerTable lines={q.lines} total={q.total} currency={q.currency} />
            <p class="muted small">{T.policy[q.cancellationPolicy ?? ''] || q.cancellationPolicy || ''}</p>
          </>
        );
      }
      if (kind === 'listing') {
        const l = await titleOf(a.intentionId);
        if (!l) throw new Error();
        return (
          <>
            <h2>{l.title}</h2>
            <p class="muted">
              {l.city} · {T.perNight.replace('{price}', money(l.nightlyPrice, l.currency))}
            </p>
            <p>
              <a href={`../listing/${keep}#${id}`} target="_blank" rel="noopener">
                {a.operation === 'PublishListing' ? T.seeAsTravellers : T.seeListing}
              </a>
            </p>
          </>
        );
      }
      if (kind === 'booking') {
        const b = await get<{
          listingId: string;
          checkIn?: string;
          checkOut: string;
          lines?: Line[];
          total: number;
          currency: string;
        }>('/bookings/' + id);
        const l = await titleOf(b.listingId);
        return (
          <>
            <h2>{l ? l.title : T.aStay}</h2>
            <p class="muted">{b.checkIn ? day(b.checkIn) + ' → ' + day(b.checkOut) : ''}</p>
            {b.lines && <LedgerTable lines={b.lines} total={b.total} currency={b.currency} />}
            <p>
              <a href={`../bookings/${keep}#${id}`} target="_blank" rel="noopener">
                {T.seeBooking}
              </a>
            </p>
          </>
        );
      }
      if (kind === 'proposal') {
        const d = await get<{ holder: string; iban: string; current?: { holder: string; iban: string } | null }>(
          '/hosts/me/bank-details/proposals/' + id,
        );
        const iban = (v: string) =>
          String(v)
            .replace(/(.{4})/g, '$1 ')
            .trim();
        return (
          <>
            <h2>{T.newDetails}</h2>
            <p>
              <b>{d.holder}</b>
              <br />
              <span class="tabular">{iban(d.iban)}</span>
            </p>
            {d.current ? (
              <p class="muted small">
                {T.replacing.replace('{holder}', d.current.holder).replace('{iban}', iban(d.current.iban))}
              </p>
            ) : (
              <p class="muted small">{T.firstDetails}</p>
            )}
          </>
        );
      }
      if (kind === 'report') {
        const x = await get<{ kind: string; reason: string; details?: string; subjectId: string }>(
          '/admin/reports/' + id,
        );
        return (
          <>
            <h2>{T.reportKinds[x.kind] || x.kind}</h2>
            <p>
              {T.reason} <b>{T.reasons[x.reason] || x.reason}</b>
            </p>
            {x.details && <blockquote class="muted">{x.details}</blockquote>}
            {x.kind === 'listing' && (
              <p>
                <a href={`../listing/${keep}#${encodeURIComponent(x.subjectId)}`} target="_blank" rel="noopener">
                  {T.seeListing}
                </a>
              </p>
            )}
          </>
        );
      }
      if (kind === 'audience') {
        const args = (a.arguments || {}) as { text?: string; accountIds?: string[] };
        const q = new URLSearchParams({ kind: a.intentionId, text: String(args.text || '') });
        if (Array.isArray(args.accountIds) && args.accountIds.length) q.set('accountIds', args.accountIds.join(','));
        const r = await get<{ recipients: number }>('/team-messages/audience?' + q);
        return (
          <>
            <h2>{T.audiences[a.intentionId] || a.intentionId}</h2>
            <p class="muted">{T.reach.replace('{n}', String(r.recipients))}</p>
          </>
        );
      }
      if (kind === 'account') {
        const x = await get<{ email?: string; status: string }>('/admin/accounts/' + id);
        return (
          <>
            <h2>{x.email || a.intentionId}</h2>
            <p class="muted">{(T.accountStatus && T.accountStatus[x.status]) || x.status}</p>
          </>
        );
      }
      if (kind === 'moderation') {
        const x = await get<{ title: string; status: string; documentsPage?: string }>('/admin/listings/' + id);
        // An address the API answers is followed at https only (S.followable).
        const documents = x.documentsPage ? S().followable(x.documentsPage) : null;
        return (
          <>
            <h2>{x.title}</h2>
            <p class="muted">{T.listingStatus[x.status] || x.status}</p>
            {documents && a.operation !== 'ReinstateListing' && (
              <p>
                <a href={documents} target="_blank" rel="noopener">
                  {T.documents}
                </a>
              </p>
            )}
            <p>
              <a href={`../listing/${keep}#${id}`} target="_blank" rel="noopener">
                {T.seeListing}
              </a>
            </p>
          </>
        );
      }
      if (kind === 'feature') {
        // The feature as it stands now: the decision asked, its arguments, is shown above it.
        const x = await get<{
          description: string;
          feature: string;
          state: string;
          until?: string;
          beneficiaries?: unknown[];
        }>('/admin/features/' + id);
        const state = (T.featureStates[x.state] || x.state).replace('{date}', x.until ? day(x.until.slice(0, 10)) : '');
        const named = (x.beneficiaries || []).map(beneficiary);
        return (
          <>
            <h2>{x.description}</h2>
            <p class="muted">{x.feature}</p>
            <p>
              {T.now} <b>{state}</b>
            </p>
            {x.state === 'reserved' && <p class="muted">{named.length ? named.join(', ') : T.noBeneficiary}</p>}
          </>
        );
      }
      throw new Error();
    };
    read()
      .catch(() => <p class="muted">{T.about.replace('{id}', a.intentionId)}</p>)
      .then(view => !gone && setShown(view));
    return () => {
      gone = true;
    };
  }, [a, auth, T]);

  return (
    <section class="auth-card" id="intention">
      {shown}
    </section>
  );
}
