import { useEffect, useRef } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { formatDay, httpLink, longDay } from '@web/lib/agenda';
import { fill, S, words } from '@web/lib/akoste';
import { isKind, KIND_ICONS, PIN_ICON } from '@web/lib/trip';
import type { DeckCardData } from '@web/stores/trip';

const hoursOf = (d: { opens: string | null; closes: string | null } | undefined): string =>
  d && d.opens ? `${d.opens}${d.closes ? `–${d.closes}` : ''}` : '';

/** When a card happens: a day to choose among those it is open, its dates and hours, or its day. */
function When({ card }: { card: DeckCardData }) {
  const T = words();
  const short = (iso: string) => longDay(iso, T.locale);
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
                  name="deck-day"
                  value={d.day}
                  defaultChecked={d.day === card.day}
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
    const dates =
      card.firstDay === card.lastDay
        ? short(card.firstDay)
        : fill(T.dates, { from: S().day(card.firstDay, T.locale), to: S().day(card.lastDay || '', T.locale) });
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
export function DeckCard({ card, onDecide }: { card: DeckCardData; onDecide: (keep: boolean) => void }) {
  const T = words();
  const element = useRef<HTMLElement>(null);
  const decide = useRef(onDecide);
  decide.current = onDecide;
  useEffect(() => {
    const el = element.current;
    if (!el) return;
    let start: { x: number; id: number } | null = null;
    const lean = (dx: number) => {
      el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
      el.dataset.lean = dx > 40 ? 'keep' : dx < -40 ? 'pass' : '';
    };
    const down = (e: PointerEvent) => {
      if ((e.target as Element).closest('a, input, label') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      start = { x: e.clientX, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
    };
    const move = (e: PointerEvent) => {
      if (start && e.pointerId === start.id) lean(e.clientX - start.x);
    };
    const release = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      start = null;
      el.classList.remove('dragging');
      if (Math.abs(dx) > Math.min(110, el.offsetWidth / 3)) return void decide.current(dx > 0);
      el.style.transform = '';
      el.dataset.lean = '';
    };
    const cancel = (e: PointerEvent) => {
      if (start && e.pointerId === start.id) {
        start = null;
        el.classList.remove('dragging');
        el.style.transform = '';
        el.dataset.lean = '';
      }
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', cancel);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', release);
      el.removeEventListener('pointercancel', cancel);
    };
  }, []);

  const kind = isKind(card.kind) ? card.kind : 'activity';
  const image = httpLink(card.imageUrl);
  const url = httpLink(card.url);
  const credit = card.imageCredit && httpLink(card.imageCredit.page) ? card.imageCredit : null;
  const away =
    card.distanceKm === null || card.distanceKm === undefined
      ? ''
      : T.away.replace('{km}', String(card.distanceKm).replace('.', T.locale.startsWith('fr') ? ',' : '.'));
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
      class={`deck-card k-${kind}${card.suggestion ? ' deck-card-proposed' : ''}`}
      data-card={card.id}
      aria-labelledby="deck-card-title"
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
          {away && (
            <span class="deck-chip">
              <IconSvg path={PIN_ICON} />
              {away}
            </span>
          )}
        </div>{' '}
        <div class="deck-bottom">
          {card.proposedBy && <p class="deck-proposed">{card.proposedBy}</p>} <h3 id="deck-card-title">{card.title}</h3>{' '}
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
        {card.reason && <p class="deck-card-reason">{card.reason}</p>} <When card={card} />{' '}
        {card.hoursKnown === false && <p class="deck-note">{T.hoursUnknown}</p>}{' '}
        {card.summary && <p class="deck-card-summary">{card.summary}</p>}{' '}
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
