import { useLayoutEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { ProposalSky } from '@web/components/molecules/ProposalSky';
import { hoursOn, TimeChoice, timeIsChosen } from '@web/components/molecules/TimeChoice';
import { useSwipe } from '@web/hooks/useSwipe';
import { formatDay, httpLink, longDay, today } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { isKind, KIND_ICONS, located, PIN_ICON } from '@web/lib/trip';
import type { DeckCardData } from '@web/stores/trip';

const hoursOf = (d: { opens: string | null; closes: string | null } | undefined): string =>
  d && d.opens ? `${d.opens}${d.closes ? `–${d.closes}` : ''}` : '';

/**
 * When a card happens: a day to choose among those it can be done on, when there are several (the storm fresh-proposals); else its
 * dates and hours, or its day.
 */
function When({ card, onDay, name }: { card: DeckCardData; onDay: (day: string) => void; name: string }) {
  const T = words();
  const short = (iso: string) => longDay(iso, T.locale);
  if (card.days && card.days.length === 1) {
    const hours = hoursOf(card.days[0]);
    return (
      <p class="deck-card-when">
        {short(card.days[0].day)}
        {hours ? ` · ${hours}` : ''}
      </p>
    );
  }
  if (card.days && card.days.length)
    return (
      <fieldset class="deck-days">
        <legend>{T.deckDay}</legend>
        <div class="deck-chips">
          {card.days.map(d => {
            const hours = hoursOf(d);
            return (
              <label key={d.day} title={short(d.day)}>
                <input
                  type="radio"
                  name={name}
                  value={d.day}
                  defaultChecked={d.day === card.day}
                  onChange={() => onDay(d.day)}
                  aria-label={short(d.day) + (hours ? `, ${hours}` : '')}
                />
                <small>{formatDay(d.day, T.locale, { weekday: 'short' })}</small>
                <strong>{formatDay(d.day, T.locale, { day: 'numeric', month: 'short' })}</strong>
                {hours && <small>{hours}</small>}
              </label>
            );
          })}
        </div>
      </fieldset>
    );
  if (card.firstDay) {
    const hours = [card.time, card.endTime].filter(Boolean).join(' – ');
    // A span said short, on one line with the time to choose (the owner, 1 January 2027): « 1 déc. → 3 janv. », the year only
    // when it is not this one.
    const year = today().slice(0, 4);
    const brief = (iso: string) =>
      formatDay(iso, T.locale, {
        day: 'numeric',
        month: 'short',
        ...(iso.startsWith(year) ? {} : { year: 'numeric' }),
      });
    const dates =
      card.firstDay === card.lastDay
        ? short(card.firstDay)
        : `${brief(card.firstDay)} → ${brief(card.lastDay || card.firstDay)}`;
    return (
      <p class="deck-card-when">
        {dates}
        {hours ? ` · ${hours}` : ''}
      </p>
    );
  }
  if (card.day)
    return (
      <p class="deck-card-when">
        {short(card.day)}
        {card.time ? ` · ${card.time}` : ''}
      </p>
    );
  return null;
}

/**
 * A card of a stage's pack: the picture (or the kind's colours) with the title on it, then the day to choose, why, and who says
 * so. It follows the finger or the mouse; let go far enough to one side, it is kept (right) or passed (left).
 */
/**
 * A card of the deck. `behind`, it is the next one, under the card on top: drawn the same, seen when the top one is moved away, but
 * out of reach (no swipe, nothing read aloud or focused) until it comes on top.
 */
export function DeckCard({
  card,
  onDecide,
  behind = false,
}: {
  card: DeckCardData;
  onDecide: (keep: boolean) => void;
  behind?: boolean;
}) {
  const T = words();
  const element = useRef<HTMLElement>(null);
  const still = useRef<HTMLElement>(null);
  useSwipe(behind ? still : element, onDecide);
  const [day, setDay] = useState(card.day ?? card.days?.[0]?.day ?? null);
  // A description cut short fades out under « Voir plus »; opened, it is read whole and the picture gives it room, so that the
  // card still fits the screen (the owner, 1 January 2027).
  const summary = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState(false);
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const p = summary.current;
    if (p && !more) setCut(p.scrollHeight > p.clientHeight + 1);
  }, [card.summary, more]);
  const fr = T.locale.startsWith('fr');
  const hours = hoursOn(card, day);

  const kind = isKind(card.kind) ? card.kind : 'activity';
  const image = httpLink(card.imageUrl);
  const url = httpLink(card.url);
  const credit = card.imageCredit && httpLink(card.imageCredit.page) ? card.imageCredit : null;
  const away =
    card.distanceKm === null || card.distanceKm === undefined
      ? ''
      : T.away.replace('{km}', String(card.distanceKm).replace('.', T.locale.startsWith('fr') ? ',' : '.'));
  const point = card.place && located(card.place) ? card.place : null;
  const mapUrl = point ? `https://www.google.com/maps/search/?api=1&query=${point.lat},${point.lng}` : null;
  const foot = [
    card.publisher ? <span key="by">{T.by.replace('{name}', card.publisher)}</span> : null,
    credit ? (
      <a key="photo" href={httpLink(credit.page) as string} rel="noopener noreferrer" target="_blank">
        {T.photo.replace('{credit}', [credit.author, credit.licence].filter(Boolean).join(', ') || 'Wikimedia Commons')}
      </a>
    ) : null,
  ].filter(Boolean);
  return (
    <article
      ref={element}
      class={`${behind ? 'deck-card-next' : 'deck-card'} k-${kind}${card.suggestion ? ' deck-card-proposed' : ''}${more ? ' reading' : ''}`}
      data-card={behind ? undefined : card.id}
      aria-labelledby={behind ? undefined : 'deck-card-title'}
      aria-hidden={behind ? 'true' : undefined}
      inert={behind}
    >
      <div class="deck-hero">
        {image ? (
          <img
            class="deck-card-image"
            src={image}
            alt=""
            loading="lazy"
            referrerpolicy="no-referrer"
            draggable={false}
          />
        ) : (
          <div class="deck-card-image deck-card-blank" aria-hidden="true">
            <IconSvg path={KIND_ICONS[kind]} />
          </div>
        )}{' '}
        <div class="deck-shade" aria-hidden="true" />{' '}
        <div class="deck-top">
          <span class="deck-chip deck-chip-kind">
            <IconSvg path={KIND_ICONS[kind]} />
            {T.kinds[kind]}
          </span>{' '}
          {/* Touched, the distance opens the place on Google Maps, in a new tab (the owner, 1 January 2027); a link is not swiped. */}
          {away && mapUrl ? (
            <a
              class="deck-chip deck-chip-map"
              href={mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-map=""
              aria-label={`${away} · ${T.locale.startsWith('fr') ? 'voir sur Google Maps' : 'see on Google Maps'}`}
            >
              <IconSvg path={PIN_ICON} />
              {away}
            </a>
          ) : (
            away && (
              <span class="deck-chip">
                <IconSvg path={PIN_ICON} />
                {away}
              </span>
            )
          )}
        </div>{' '}
        <div class="deck-bottom">
          {card.proposedBy && <p class="deck-proposed">{card.proposedBy}</p>}{' '}
          <h3 id={behind ? undefined : 'deck-card-title'} class={card.title.length > 40 ? 'long' : undefined}>
            {card.title}
          </h3>{' '}
          {card.place && card.place.name && <p>{card.place.name}</p>}
        </div>{' '}
        <span class="deck-stamp deck-stamp-keep" aria-hidden="true">
          {T.keep}
        </span>{' '}
        <span class="deck-stamp deck-stamp-pass" aria-hidden="true">
          {T.pass}
        </span>
      </div>{' '}
      <div class="deck-card-body">
        {card.reason && <p class="deck-card-reason">{card.reason}</p>}{' '}
        <div class="deck-when-row">
          <When card={card} onDay={setDay} name={behind ? 'deck-day-next' : 'deck-day'} />{' '}
          {!card.suggestion && timeIsChosen(hours, card.time) && (
            <TimeChoice key={day} hours={hours} value={card.time} locale={T.locale} class="deck-time" brief />
          )}
        </div>{' '}
        <ProposalSky item={card} locale={T.locale} />{' '}
        {card.hoursKnown === false && <p class="deck-note">{T.hoursUnknown}</p>}{' '}
        {card.summary && (
          <div class={`deck-summary${cut && !more ? ' cut' : ''}`}>
            <p ref={summary} class={`deck-card-summary${more ? ' whole' : ''}`}>
              {card.summary}
            </p>
            {(cut || more) && !behind && (
              <button
                type="button"
                class="deck-more"
                data-action="deck-more"
                aria-expanded={more ? 'true' : 'false'}
                onClick={() => setMore(!more)}
              >
                {more ? (fr ? 'Voir moins' : 'Show less') : fr ? 'Voir plus' : 'Show more'}
              </button>
            )}
          </div>
        )}{' '}
        {url && (
          <p>
            <a class="deck-open" href={url} rel="noopener noreferrer" target="_blank">
              {T.openLink}
            </a>
          </p>
        )}{' '}
        {foot.length > 0 && <p class="deck-foot">{foot}</p>}
      </div>
    </article>
  );
}
