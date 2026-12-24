import { useState } from 'preact/hooks';

import { Visa } from '@web/components/atoms/Visa';
import { month, StampList, type StampWords } from '@web/components/molecules/StampList';
import type { Passport, Rating } from '@web/stores/passport';

const ELEMENTS = ['photo', 'presentation', 'languages', 'city', 'since', 'stamps'];

/** The words of the card, in the language of whoever draws it (the site's dictionary, a view's texts). */
export interface CardWords {
  noName: string;
  photoAlt: string;
  visaEmail: string;
  visaTwoFactor: string;
  /** After a visa not yet obtained. */
  visaMissing: string;
  speaks: string;
  since: (month: string) => string;
  /** The hosts' rating of the traveller, on the site's card; a card without these says no rating. */
  reviews?: (count: number) => string;
  noReviews?: string;
}

/**
 * How the card is marked up: the site's page (`#card-body`, its classes) or the assistant's views (`.inside`, the classes and the
 * attribute their styles and their tests read). The same card, its elements in the same order, each shown on the same condition.
 */
export type CardLook = 'page' | 'view';

/** The traveller's name on the card: the one a host reads is made already; the traveller's own is the first name and an initial. */
export function passportName(p: Passport, noName: string): string {
  if ('name' in p) return p.name || noName;
  const initial = [...(p.lastName || '')][0];
  return p.firstName ? p.firstName + (initial ? ' ' + initial.toUpperCase() + '.' : '') : noName;
}

/** The letters of the face where there is no photo: the name's initials. */
export function passportLetters(p: Passport): string {
  const initial = [...(p.lastName || '')][0];
  return (
    'name' in p
      ? (p.name || '?')
          .split(/\s+/)
          .map(word => [...word][0] || '')
          .join('')
          .slice(0, 2)
      : (p.firstName || '?')[0] + (initial || '')
  ).toUpperCase();
}

/**
 * The face: the photo, or the initials; in a view, a photo that does not load gives way to the initials, as the vanilla view did.
 * Keyed by its address where it is drawn, so that another photo is tried again.
 */
function Face({
  src,
  alt,
  letters,
  fallback,
}: {
  src: string | null;
  alt: string;
  letters: string;
  fallback: boolean;
}) {
  const [failed, setFailed] = useState(false);
  if (src && !failed)
    return <img class="face" src={src} alt={alt} onError={fallback ? () => setFailed(true) : undefined} />;
  return (
    <div class="face" aria-hidden="true">
      {letters}
    </div>
  );
}

/**
 * The passport's card as a host sees it: the name and the visas always, each other element only when it is shown. The traveller's
 * own passport says what it shows; the one a host reads holds only what is shown, its name already made. Drawn by the site's
 * passport page (`#card-body`) and by the assistant's views of a passport (ADR 232), from what each one read: the passport, its
 * photo's address, the hosts' rating where the site shows it, the words of whoever draws it.
 */
export function PassportCardBody({
  passport: p,
  photoUrl,
  rating,
  words: T,
  locale,
  stamps,
  look = 'page',
}: {
  passport: Passport | null;
  photoUrl: string | null;
  rating?: Rating;
  words: CardWords;
  locale: string;
  /** The stamps on the card, in their words; none on a card drawn without them. */
  stamps?: { words: StampWords; day: (iso: string) => string } | null;
  look?: CardLook;
}) {
  const view = look === 'view';
  if (!p) return view ? <div class="inside" /> : <div class="pp-body" id="card-body" />;
  const shown = new Set(p.shown || ELEMENTS.filter(e => (p as Record<string, unknown>)[e] !== undefined));
  const where = [
    shown.has('city') && p.city ? p.city : '',
    shown.has('since') && p.since ? T.since(month(p.since, locale)) : '',
  ].filter(Boolean);
  const stays = shown.has('stamps') && Array.isArray(p.stamps) ? p.stamps.slice(0, p.welcome ? 5 : 6) : [];
  const languages = shown.has('languages') && Array.isArray(p.languages) ? p.languages : [];
  const marked = view ? 'attribute' : 'class';
  return (
    <div class={view ? 'inside' : 'pp-body'} id={view ? undefined : 'card-body'}>
      <Face
        key={photoUrl ?? ''}
        src={shown.has('photo') ? photoUrl : null}
        alt={T.photoAlt}
        letters={passportLetters(p)}
        fallback={view}
      />
      <h2>{passportName(p, T.noName)}</h2>
      {where.length > 0 && <p class={view ? 'muted' : 'where'}>{where.join(' · ')}</p>}
      <div class="visas">
        <Visa on={Boolean(p.visas.emailVerified)} label={T.visaEmail} missing={T.visaMissing} marked={marked} />
        <Visa on={Boolean(p.visas.twoFactor)} label={T.visaTwoFactor} missing={T.visaMissing} marked={marked} />
      </div>
      {shown.has('presentation') && p.presentation && <p class={view ? undefined : 'bio'}>{p.presentation}</p>}
      {languages.length > 0 &&
        (view ? (
          <p class="muted">{`${T.speaks} ${languages.join(', ')}`}</p>
        ) : (
          <p class="speaks">
            {T.speaks} <strong>{languages.join(', ')}</strong>
          </p>
        ))}
      {T.reviews && (
        <p class="rating">
          {rating ? (
            <>
              ★ <strong>{rating.average.toLocaleString(locale, { maximumFractionDigits: 1 })}</strong> ·{' '}
              {T.reviews(rating.count)}
            </>
          ) : (
            T.noReviews
          )}
        </p>
      )}
      {stamps && (stays.length > 0 || p.welcome) && (
        <StampList
          stamps={stays}
          withCountry={false}
          welcome={p.welcome}
          accountId={p.accountId}
          words={stamps.words}
          locale={locale}
          day={stamps.day}
        />
      )}
    </div>
  );
}
