import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { Alert } from '@web/components/molecules/Alert';
import { StarsPick, StarsShown } from '@web/components/molecules/StarsPick';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

type Booking = { listingId: string; travellerId: string; checkIn: string; checkOut: string };
type Review = {
  rating?: number;
  cleanliness?: number;
  accuracy?: number;
  communication?: number;
  comment: string;
  appreciation?: string | null;
};
type Rule = { minLength: number; maxLength: number } | null;
type Read =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  | { kind: 'read'; booking: Booking; traveller: boolean; title: string; mine: Review | null; rule: Rule };

const toLogin = () => {
  const here = location.pathname + location.search + location.hash;
  location.href = '../login/' + (S().keep ? S().keep + '&' : '?') + 'next=' + encodeURIComponent(here);
};

function CommentField({ rule }: { rule: Rule }) {
  const T = words();
  return (
    <div class="field">
      <label for="review-comment">{T.comment}</label>
      <textarea id="review-comment" name="comment" rows={5} required />
      {rule && (
        <p class="hint">
          {T.commentHint.replace('{min}', String(rule.minLength)).replace('{max}', String(rule.maxLength))}
        </p>
      )}
    </div>
  );
}

/** The review written: its marks, the stamp's word for a guest, its comment; it is final. */
function Done({ review, traveller }: { review: Review; traveller: boolean }) {
  const T = words();
  return (
    <section class="auth-card" id="review-done">
      <h2>{T.yours}</h2>
      {traveller ? (
        <dl class="approval-args">
          <dt>{T.cleanliness}</dt>
          <dd>
            <StarsShown n={review.cleanliness ?? 0} />
          </dd>
          <dt>{T.accuracy}</dt>
          <dd>
            <StarsShown n={review.accuracy ?? 0} />
          </dd>
          <dt>{T.communication}</dt>
          <dd>
            <StarsShown n={review.communication ?? 0} />
          </dd>
        </dl>
      ) : (
        <dl class="approval-args">
          <dt>{T.rating}</dt>
          <dd>
            <StarsShown n={review.rating ?? 0} />
          </dd>
          <dt>{T.stampWord}</dt>
          <dd id="stamp-word">
            {review.appreciation ? T.appreciations[review.appreciation] || review.appreciation : T.noWord}
          </dd>
        </dl>
      )}
      <p>{review.comment}</p>
      <p class="muted small">{T.final}</p>
    </section>
  );
}

/**
 * A review of a stay that ended (the site's former review.js, `review/#<booking id>`), for whichever side of it reads the page: its host reviews
 * the guest (a rating, a comment, and the one word the traveller's passport shows on the stay's stamp), its traveller reviews the
 * stay (cleanliness, accuracy, communication, a comment). The page decides nothing: the API refuses what it must.
 */
export default function ReviewPage() {
  const T = words();
  const { show, hide } = useAlert();
  const command = useCommand();
  const [busy, run] = useBusy();
  const [id] = useState(() => decodeURIComponent(location.hash.replace(/^#/, '')));
  const [auth] = useState(() => S().token.get());
  const [state, setState] = useState<Read>({ kind: 'none' });
  const form = useRef<HTMLFormElement>(null);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const r = await S().call<Booking>('/bookings/' + encodeURIComponent(id), { auth });
    if (r.status === 401) return void (S().token.clear(), toLogin());
    if (r.status === 403 || r.status === 404) return setState({ kind: 'failed', message: T.notYours });
    if (r.status !== 200 || !r.data) return setState({ kind: 'failed', message: T.network });
    const booking = r.data;
    const [me, listing, written, rules] = await Promise.all([
      S().call<{ id: string }>('/accounts/me', { auth }),
      S().call<{ title: string }>('/listings/' + encodeURIComponent(booking.listingId), { auth }),
      S().call<{ traveller: Review | null; host: Review | null }>('/bookings/' + encodeURIComponent(id) + '/reviews', {
        auth,
      }),
      S().call<{ minLength: number; maxLength: number }>('/review-rules'),
    ]);
    const traveller = me.status === 200 && me.data?.id === booking.travellerId;
    const reviews = written.status === 200 && written.data ? written.data : { traveller: null, host: null };
    setState({
      kind: 'read',
      booking,
      traveller,
      title: listing.status === 200 && listing.data ? listing.data.title : T.aListing,
      mine: traveller ? reviews.traveller : reviews.host,
      rule: rules.status === 200 ? rules.data : null,
    });
  }, [id, auth, T]);

  useEffect(() => {
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    if (!S().api) show('notice', T.prelaunch);
    else if (!id) show('error', T.noId);
    else if (!auth) toLogin();
    else load().catch(() => show('error', T.network));
    return () => window.removeEventListener('hashchange', reload);
  }, [id, auth, load, show, T]);

  const submit = (traveller: boolean) => (e: Event) => {
    e.preventDefault();
    hide();
    void run(async () => {
      const data = new FormData(form.current ?? undefined);
      const body = traveller
        ? {
            cleanliness: Number(data.get('cleanliness')),
            accuracy: Number(data.get('accuracy')),
            communication: Number(data.get('communication')),
            comment: String(data.get('comment') || ''),
          }
        : {
            rating: Number(data.get('rating')),
            comment: String(data.get('comment') || ''),
            appreciation: data.get('appreciation') ? String(data.get('appreciation')) : null,
          };
      const path = '/bookings/' + encodeURIComponent(id) + (traveller ? '/review' : '/guest-review');
      const outcome = await command(path, { body, auth });
      if (!outcome) return;
      show('success', T.sent);
      await load();
    });
  };

  return (
    <div class="account-col">
      <Alert />
      <div id="review">
        {state.kind === 'loading' && <p class="muted">{T.loading}</p>}
        {state.kind === 'failed' && <p class="alert error">{state.message}</p>}
        {state.kind === 'read' && (
          <>
            <p class="kicker">{state.traveller ? T.kickerStay : T.kickerGuest}</p>
            <h1>{state.title}</h1>
            <p class="muted">
              {S().day(state.booking.checkIn, T.locale)} → {S().day(state.booking.checkOut, T.locale)}
            </p>
            <div id="review-body">
              {state.mine ? (
                <Done review={state.mine} traveller={state.traveller} />
              ) : (
                <form id="review-form" class="auth-card" ref={form} onSubmit={submit(state.traveller)}>
                  {state.traveller ? (
                    <>
                      <StarsPick name="cleanliness" label={T.cleanliness} />
                      <StarsPick name="accuracy" label={T.accuracy} />
                      <StarsPick name="communication" label={T.communication} />
                      <CommentField rule={state.rule} />
                    </>
                  ) : (
                    <>
                      <StarsPick name="rating" label={T.rating} />
                      <CommentField rule={state.rule} />
                      <fieldset class="setting-family">
                        <legend>{T.stampWord}</legend>
                        <p class="hint">{T.stampHint}</p>
                        <div class="chips-pick">
                          <label class="chip-pick">
                            <input type="radio" name="appreciation" value="" defaultChecked />
                            <span>{T.noWord}</span>
                          </label>
                          {Object.entries(T.appreciations as Record<string, string>).map(([value, label]) => (
                            <label class="chip-pick" key={value}>
                              <input type="radio" name="appreciation" value={value} />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    </>
                  )}
                  <p class="hint">{T.once}</p>
                  <Button class="pill-btn primary" type="submit" busy={busy}>
                    {state.traveller ? T.sendStay : T.sendGuest}
                  </Button>
                </form>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
