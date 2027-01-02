import { useEffect, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { S } from '@web/lib/akoste';
import { copyText } from '@web/lib/clipboard';
import type { Trip } from '@web/lib/trip';
import { oneDecimal, reviewWords, sharedLink } from '@web/lib/tripReviewWords';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

const STAR = 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9Z';

/** Five stars, read-only or to choose from. */
export function Stars({ value, onPick, label }: { value: number; onPick?: (n: number) => void; label: string }) {
  const W = reviewWords();
  if (!onPick)
    return (
      <span class="trip-stars" role="img" aria-label={W.star(Math.round(value))}>
        {[1, 2, 3, 4, 5].map(n => (
          <svg key={n} viewBox="0 0 24 24" aria-hidden="true" class={n <= Math.round(value) ? 'on' : ''}>
            <path d={STAR} />
          </svg>
        ))}
      </span>
    );
  return (
    <span class="trip-stars pick" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map(n => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={n === value}
          aria-label={W.star(n)}
          class={n <= value ? 'on' : ''}
          data-star={n}
          onClick={() => onPick(n)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={STAR} />
          </svg>
        </button>
      ))}
    </span>
  );
}

/** Akoste's today for a trip, read from its « now » once; known at once when the page gave it. */
function useToday(tripId: string, given?: string): string | null {
  const [today, setToday] = useState<string | null>(given ?? null);
  useEffect(() => {
    if (given || !S().api) return;
    let gone = false;
    void S()
      .call<{ today: string }>(`/trips/${encodeURIComponent(tripId)}/now`, { auth: S().token.get() })
      .then(({ status, data }) => !gone && status === 200 && data?.today && setToday(data.today))
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [tripId, given]);
  return given ?? today;
}

/**
 * A trip's review, from its last day on (the storm trip-review): the member's own rating (five stars) and word, said or changed;
 * the group's reviews and their average; and the trip's public link, shared through the phone's own sharing (or copied), and
 * taken back. Before the last day, nothing.
 */
export function TripReview({ trip, me, today: given }: { trip: Trip; me: string | null; today?: string }) {
  const W = reviewWords();
  const today = useToday(trip.id, given);
  const reviews = trip.reviews ?? [];
  const mine = reviews.find(r => r.accountId === me) ?? null;
  const [editing, setEditing] = useState(!mine);
  const [rating, setRating] = useState(mine?.rating ?? 0);
  const [comment, setComment] = useState(mine?.comment ?? '');
  useEffect(() => {
    setEditing(!mine);
    setRating(mine?.rating ?? 0);
    setComment(mine?.comment ?? '');
  }, [mine?.at]);
  if (!today || today < trip.to) return null;
  const base = `/trips/${encodeURIComponent(trip.id)}`;
  const nameOf = (accountId: string) =>
    accountId === me ? W.you : (trip.members.find(m => m.accountId === accountId)?.name ?? W.someone);
  const average = reviews.length ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0;

  const save = async () => {
    if (!rating) return useAlert.getState().show('error', W.pick);
    const { command, auth, reread } = useTrip.getState();
    const body = { rating, comment: comment.trim() || null };
    if (await command!(`${base}/review`, { method: 'PUT', body, auth })) await reread(W.saved);
  };
  const shareOut = async (key: string) => {
    const url = sharedLink(key);
    const text = W.shareText(trip.name);
    if (navigator.share) {
      try {
        await navigator.share({ title: trip.name, text, url });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return;
      }
    }
    if (await copyText(url)) useAlert.getState().show('notice', W.copied);
  };
  const share = async () => {
    if (trip.share) return shareOut(trip.share.key);
    const { command, auth, reread } = useTrip.getState();
    const outcome = await command!(`${base}/share`, { method: 'PUT', auth });
    const key = (outcome?.result as { key?: string } | undefined)?.key;
    await reread(null);
    if (key) await shareOut(key);
  };
  const unshare = async () => {
    const { command, auth, reread } = useTrip.getState();
    if (await command!(`${base}/share`, { method: 'DELETE', auth })) await reread(W.unshared);
  };

  return (
    <section class="trip-review" id="trip-review" aria-labelledby="trip-review-title">
      <h2 id="trip-review-title">{mine && !editing ? W.title : W.ask}</h2>
      {editing ? (
        <form
          class="trip-review-form"
          onSubmit={e => {
            e.preventDefault();
          }}
        >
          <Stars value={rating} onPick={setRating} label={W.stars} />
          <label class="trip-review-word">
            <span>{W.comment}</span>
            <textarea
              name="comment"
              rows={3}
              maxLength={2000}
              placeholder={W.commentHint}
              value={comment}
              onInput={e => setComment((e.target as HTMLTextAreaElement).value)}
            />
          </label>
          <BusyButton class="pill-btn primary" data-action="save-review" work={save}>
            {W.save}
          </BusyButton>
        </form>
      ) : (
        mine && (
          <p class="trip-review-mine">
            <Stars value={mine.rating} label={W.stars} /> <b>{W.mine(mine.rating)}</b>{' '}
            <button type="button" class="link-btn" data-action="edit-review" onClick={() => setEditing(true)}>
              {W.change}
            </button>
          </p>
        )
      )}
      {reviews.length > 0 && (
        <div class="trip-review-group">
          <h3>
            {W.group} · <span data-average>{W.average(oneDecimal(average), reviews.length)}</span>
          </h3>
          <ul>
            {reviews.map(r => (
              <li key={r.accountId} data-review={r.accountId}>
                <p>
                  <b>{nameOf(r.accountId)}</b> <Stars value={r.rating} label={W.star(r.rating)} />
                </p>
                {r.comment && <p class="trip-review-comment">{r.comment}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div class="trip-review-share">
        {trip.share && <p class="muted">{W.shared}</p>}
        <p class="actions">
          <BusyButton class="pill-btn" data-action="share-trip" work={share}>
            {trip.share ? W.shareAgain : W.share}
          </BusyButton>{' '}
          {trip.share && (
            <BusyButton class="pill-btn" data-action="unshare-trip" work={unshare}>
              {W.unshare}
            </BusyButton>
          )}
        </p>
      </div>
    </section>
  );
}
