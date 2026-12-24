import { MissingPhoto, Photo } from '@web/components/atoms/Photo';

/** A listing as a search answers it, what its card shows. */
export interface CardListing {
  id: string;
  title: string;
  city?: string | null;
  country?: string | null;
  capacity: number;
  nightlyPrice: number;
  cleaningFee?: number | null;
  currency: string;
  photos?: { id: string; url: string }[];
  rating?: { overall: number; count: number } | null;
  example?: boolean;
  verified?: boolean;
  bookingMode?: string;
  /** Its price in the currency the search asked for, about. */
  indicative?: { currency: string; nightlyPrice: number } | null;
}

/** The words of a card, in the person's language. */
export interface CardWords {
  coverOf: string;
  photoMissing: string;
  noCover: string;
  photoCount: (count: number) => string;
  exampleBadge: string;
  verified: string;
  onRequest?: string;
  guests: (count: number) => string;
  rating: (score: string, count: number) => string;
  noRating: string;
  perNight: string;
  about: string;
  plusCleaning: (fee: string) => string;
  open: string;
}

/**
 * A listing as a card in the assistant's views (`article.card`): its cover, what names it, what it costs a night (about, in the
 * currency asked for, when it is priced in another), its badges; the host's text as text. With `onOpen`, a button asks for it.
 * Not the site's SearchHomeCard: that one is a link to the listing's page, drawn with the site's scenes and words; a view links
 * nowhere, and asks.
 */
export function ListingCard({
  listing,
  words: t,
  money,
  score,
  onOpen,
  eager = false,
  onLoaded,
}: {
  listing: CardListing;
  words: CardWords;
  money: (minor: number, currency: string) => string;
  score: (value: number) => string;
  onOpen?: (listing: CardListing) => void;
  /** The first covers load at once: a lazy image in a frame the host sizes after it renders may never be asked for. */
  eager?: boolean;
  onLoaded?: () => void;
}) {
  const photos = Array.isArray(listing.photos) ? listing.photos : [];
  const cover = photos[0];
  const title = `title-${listing.id}`;
  const indicative = listing.indicative && listing.indicative.currency !== listing.currency ? listing.indicative : null;
  const badges = [
    listing.example ? (
      <span class="badge" data-status="draft">
        {t.exampleBadge}
      </span>
    ) : null,
    listing.verified ? (
      <span class="badge" data-status="published">
        {t.verified}
      </span>
    ) : null,
    listing.bookingMode === 'request' && t.onRequest ? (
      <span class="badge" data-mode="request">
        {t.onRequest}
      </span>
    ) : null,
  ].filter(Boolean);
  return (
    <article class="card" data-listing={listing.id} aria-labelledby={title}>
      <div class="card-cover">
        {cover ? (
          <Photo
            src={cover.url}
            alt={`${t.coverOf} – ${listing.title}`}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            photoId={cover.id}
            missing={{ label: t.photoMissing, text: t.photoMissing, photoId: cover.id }}
            onLoaded={onLoaded}
          />
        ) : (
          <MissingPhoto label={t.noCover} text={t.noCover} />
        )}
        {photos.length > 1 ? <span class="counter">{t.photoCount(photos.length)}</span> : null}
      </div>
      <div class="card-body">
        <h3 id={title}>{listing.title}</h3>
        <p class="muted">{[listing.city, listing.country].filter(Boolean).join(', ')}</p>
        <p class="muted">
          {[
            t.guests(listing.capacity),
            listing.rating ? t.rating(score(listing.rating.overall), listing.rating.count) : t.noRating,
          ].join(' · ')}
        </p>
        {badges.length ? <div class="row">{badges}</div> : null}
        <p class="card-price">
          <strong>{money(listing.nightlyPrice, listing.currency)}</strong> <span class="muted">{t.perNight}</span>
          {indicative ? (
            <span class="muted">{` (${t.about} ${money(indicative.nightlyPrice, indicative.currency)})`}</span>
          ) : null}
        </p>
        {listing.cleaningFee ? (
          <p class="muted">{t.plusCleaning(money(listing.cleaningFee, listing.currency))}</p>
        ) : null}
        {onOpen ? (
          <button type="button" class="card-open" aria-describedby={title} onClick={() => onOpen(listing)}>
            {t.open}
          </button>
        ) : null}
      </div>
    </article>
  );
}
