import { month, StampList } from '@web/components/molecules/StampList';
import { words } from '@web/lib/akoste';
import { usePassport } from '@web/stores/passport';

const ELEMENTS = ['photo', 'presentation', 'languages', 'city', 'since', 'stamps'];

function Visa({ on, label }: { on: boolean; label: string }) {
  const T = words();
  return (
    <span class={'visa' + (on ? '' : ' missing')}>
      {on ? '✓' : '·'} {label}
      {on ? '' : ' — ' + T.visaMissing}
    </span>
  );
}

/** The passport's card as a host sees it (`#card-body`): the name and the visas always, each other element only when it is shown. */
export function PassportCardBody() {
  const T = words();
  const { passport: p, photoUrl, rating } = usePassport();
  if (!p) return <div class="pp-body" id="card-body" />;
  // The traveller's own passport says what it shows; the one a host reads holds only what is shown, its name already made.
  const shown = new Set(p.shown || ELEMENTS.filter(e => (p as Record<string, unknown>)[e] !== undefined));
  const initial = [...(p.lastName || '')][0];
  const name =
    'name' in p
      ? p.name || T.noName
      : p.firstName
        ? p.firstName + (initial ? ' ' + initial.toUpperCase() + '.' : '')
        : T.noName;
  const letters = (
    'name' in p
      ? (p.name || '?')
          .split(' ')
          .map(w => w[0])
          .join('')
          .slice(0, 2)
      : (p.firstName || '?')[0] + (initial || '')
  ).toUpperCase();
  const where = [
    shown.has('city') && p.city ? p.city : '',
    shown.has('since') && p.since ? T.since.replace('{month}', month(p.since, T.locale)) : '',
  ].filter(Boolean);
  const stays = shown.has('stamps') ? p.stamps.slice(0, p.welcome ? 5 : 6) : [];
  return (
    <div class="pp-body" id="card-body">
      {shown.has('photo') && photoUrl ? (
        <img class="face" src={photoUrl} alt={T.photoAlt} />
      ) : (
        <div class="face" aria-hidden="true">
          {letters}
        </div>
      )}
      <h2>{name}</h2>
      {where.length > 0 && <p class="where">{where.join(' · ')}</p>}
      <div class="visas">
        <Visa on={Boolean(p.visas.emailVerified)} label={T.visaEmail} />
        <Visa on={Boolean(p.visas.twoFactor)} label={T.visaTwoFactor} />
      </div>
      {shown.has('presentation') && p.presentation && <p class="bio">{p.presentation}</p>}
      {shown.has('languages') && p.languages.length > 0 && (
        <p class="speaks">
          {T.speaks} <strong>{p.languages.join(', ')}</strong>
        </p>
      )}
      <p class="rating">
        {rating ? (
          <>
            ★ <strong>{rating.average.toLocaleString(T.locale, { maximumFractionDigits: 1 })}</strong> ·{' '}
            {T.reviews.replace('{count}', String(rating.count))}
          </>
        ) : (
          T.noReviews
        )}
      </p>
      {(stays.length > 0 || p.welcome) && (
        <StampList stamps={stays} withCountry={false} welcome={p.welcome} accountId={p.accountId} />
      )}
    </div>
  );
}
