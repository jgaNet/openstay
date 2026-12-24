import { useState } from 'preact/hooks';

import type { PlannedOption, TripHost } from '@web/lib/tripView';

/** The cover of a place to stay: its first photo, or a word that there is none, or that it did not load. */
function Cover({ option, host }: { option: PlannedOption; host: TripHost }) {
  const { t } = host;
  const photo = Array.isArray(option.photos) ? option.photos[0] : null;
  const [failed, setFailed] = useState<string | null>(null);
  if (!photo)
    return (
      <div class="missing" role="img" aria-label={t.noCover}>
        {t.noCover}
      </div>
    );
  if (failed === photo.url)
    return (
      <div class="missing" role="img" aria-label={t.photoMissing}>
        {t.photoMissing}
      </div>
    );
  return (
    <img
      src={photo.url}
      alt={`${t.coverOf} – ${option.title}`}
      loading="lazy"
      referrerpolicy="no-referrer"
      onError={() => setFailed(photo.url)}
    />
  );
}

/**
 * A place to stay free on a stage's dates, as plan_trip answers it: its cover, its title, its town and its reviews, the full price
 * of the stay there, and the quote the person asks for (`onQuote`), in the conversation.
 */
export function TripOptionCard({
  option,
  host,
  onQuote,
}: {
  option: PlannedOption;
  host: TripHost;
  onQuote: () => void;
}) {
  const { t } = host;
  return (
    <article class="option" data-listing={option.id}>
      <Cover option={option} host={host} />
      <div class="body">
        <span class="title">{option.title}</span>
        <span class="muted">
          {[
            option.city,
            option.rating && option.rating.count
              ? `★ ${host.score(option.rating.overall)} (${option.rating.count})`
              : t.noRating,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <span class="total">{host.money(Number(option.total), option.currency)}</span>
        <button type="button" onClick={onQuote}>
          {t.quote}
        </button>
      </div>
    </article>
  );
}
