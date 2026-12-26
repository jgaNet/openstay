import { useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { ProposalSky } from '@web/components/molecules/ProposalSky';
import { hoursOn, TimeChoice, timeIsChosen } from '@web/components/molecules/TimeChoice';
import { useSwipe } from '@web/hooks/useSwipe';
import { formatDay, httpLink, longDay } from '@web/lib/agenda';
import { isKind, KIND_ICONS, PIN_ICON } from '@web/lib/trip';
import type { DeckCardData } from '@web/stores/trip';

const CALENDAR_ICON = 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z';

/** The words a card of a stage says, in the person's language. */
export interface StageCardWords {
  keep: string;
  pass: string;
  day: string;
  between: (a: string, b: string) => string;
  photo: (credit: string) => string;
  away: (km: number) => string;
  hoursUnknown: string;
  publisher: (name: string) => string;
  openLink: string;
  kinds: Record<string, string>;
}

/** When a card happens: a day to choose among those it is open (with its hours), or its dates and hours. */
function When({
  item,
  locale,
  t,
  onDay,
}: {
  item: DeckCardData;
  locale: string;
  t: StageCardWords;
  onDay: (day: string) => void;
}) {
  const long = (iso: string) => longDay(iso, locale);
  if (item.days && item.days.length === 1) {
    const d = item.days[0];
    return (
      <p class="when">
        <IconSvg path={CALENDAR_ICON} />
        {`${long(d.day)}${d.opens ? ` · ${d.opens}–${d.closes || ''}` : ''}`}
      </p>
    );
  }
  if (item.days && item.days.length)
    return (
      <fieldset class="days">
        <legend>{t.day}</legend>
        <div class="chips">
          {item.days.map(d => (
            <label title={long(d.day)}>
              <input
                type="radio"
                name="day"
                value={d.day}
                defaultChecked={d.day === item.day}
                onChange={() => onDay(d.day)}
                aria-label={`${long(d.day)}${d.opens ? `, ${d.opens}–${d.closes || ''}` : ''}`}
              />
              <small>{formatDay(d.day, locale, { weekday: 'short' })}</small>
              <strong>{formatDay(d.day, locale, { day: 'numeric', month: 'short' })}</strong>
              {d.opens ? <small>{`${d.opens}–${d.closes || ''}`}</small> : null}
            </label>
          ))}
        </div>
      </fieldset>
    );
  if (item.day) {
    const hours = [item.time, item.endTime].filter(Boolean).join(' – ');
    const dates =
      item.firstDay && item.lastDay && item.firstDay !== item.lastDay
        ? t.between(long(item.firstDay), long(item.lastDay))
        : long(item.day);
    return (
      <p class="when">
        <IconSvg path={CALENDAR_ICON} />
        {`${dates}${hours ? ` · ${hours}` : ''}`}
      </p>
    );
  }
  return null;
}

/**
 * A card of a stage as the assistant's view draws it (`.card`, the view's own stylesheet, ADR 189): the picture (or the kind's
 * colours) with the title on it, who proposed it, then why, the day to choose, and its source. It follows the finger or the mouse
 * as the trip page's card does (DeckCard, which draws the same card with the site's markup and words): let go far enough to one
 * side, it is kept (right) or passed (left).
 */
export function StageCard({
  item,
  locale,
  t,
  onDecide,
}: {
  item: DeckCardData;
  locale: string;
  t: StageCardWords;
  onDecide: (keep: boolean) => void;
}) {
  const element = useRef<HTMLElement>(null);
  useSwipe(element, onDecide);
  const [day, setDay] = useState(item.day ?? item.days?.[0]?.day ?? null);
  const hours = hoursOn(item, day);
  const kind = isKind(item.kind) ? item.kind : 'activity';
  // A picture the frame may not load gives way to the kind's art, never to a broken image.
  const [failed, setFailed] = useState<string | null>(null);
  const link = httpLink(item.imageUrl);
  const image = link && link !== failed ? link : null;
  const url = httpLink(item.url);
  const credit = item.imageCredit && httpLink(item.imageCredit.page) ? item.imageCredit : null;
  return (
    <article ref={element} class={`card k-${kind}`} data-card={item.id} aria-labelledby="card-title">
      <div class="hero">
        {image ? (
          <img
            src={image}
            alt=""
            loading="eager"
            referrerpolicy="no-referrer"
            draggable={false}
            onError={() => setFailed(image)}
          />
        ) : (
          <div class="art" aria-hidden="true">
            <IconSvg path={KIND_ICONS[kind]} />
          </div>
        )}
        <div class="shade" aria-hidden="true" />
        <div class="top">
          <span class="chip kind">
            <IconSvg path={KIND_ICONS[kind]} />
            {t.kinds[kind]}
          </span>
          {typeof item.distanceKm === 'number' ? (
            <span class="chip">
              <IconSvg path={PIN_ICON} />
              {t.away(item.distanceKm)}
            </span>
          ) : null}
        </div>
        <div class="bottom">
          {item.proposedBy ? <p class="by">{item.proposedBy}</p> : null}
          <h2 id="card-title">{item.title}</h2>
          {item.place && item.place.name ? <p>{item.place.name}</p> : null}
        </div>
        <span class="stamp keep" aria-hidden="true">
          {t.keep}
        </span>
        <span class="stamp pass" aria-hidden="true">
          {t.pass}
        </span>
      </div>
      <div class="body">
        {item.reason ? <p class="reason">{item.reason}</p> : null}
        <When item={item} locale={locale} t={t} onDay={setDay} />
        {!item.suggestion && timeIsChosen(hours, item.time) ? (
          <TimeChoice key={day} hours={hours} value={item.time} locale={locale} class="time" />
        ) : null}
        <ProposalSky item={item} locale={locale} />
        {item.hoursKnown === false ? <p class="note">{t.hoursUnknown}</p> : null}
        {item.summary ? <p class="summary">{item.summary}</p> : null}
        {url ? (
          <p>
            <a class="open" href={url} target="_blank" rel="noopener noreferrer">
              {t.openLink}
            </a>
          </p>
        ) : null}
        {item.publisher || credit ? (
          <p class="foot">
            {item.publisher ? <span>{t.publisher(item.publisher)}</span> : null}
            {credit ? (
              <a href={httpLink(credit.page) as string} target="_blank" rel="noopener noreferrer">
                {t.photo([credit.author, credit.licence].filter(Boolean).join(', '))}
              </a>
            ) : null}
          </p>
        ) : null}
      </div>
    </article>
  );
}
