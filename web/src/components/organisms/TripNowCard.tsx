import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { nextDay, ROUTE_ICON, SKY_OF, skyPath, type TripHost, type TripNow, type TripStay } from '@web/lib/tripView';

type Conversation = { hostId?: string; messages?: { senderId: string; text?: string; sentAt: string }[] };

// The host's messages the person read in place, by conversation: kept while the view lives, read again when it comes back.
const threads = new Map<string, Conversation>();
// The reads under way, so that a drawing while one is on its way does not ask again.
const reads = new Set<string>();

/** An instant in a zone, as the card says it: its time on the card's day, else its day and its time. */
const clockOf = (host: TripHost, today: string) => (instant: string, timeZone: string) => {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return null;
  const day = at.toLocaleDateString('en-CA', { timeZone });
  const time = at.toLocaleTimeString(host.t.locale, { hour: '2-digit', minute: '2-digit', timeZone });
  return day === today ? time : `${host.long(day)} ${time}`;
};

function Item({
  text,
  action,
  children,
  ...attrs
}: {
  text: string;
  action?: { label: string; run: () => void } | null;
  children?: ComponentChildren;
  [attr: `data-${string}`]: string;
}) {
  return (
    <li {...attrs}>
      <span>{text}</span>
      {action ? (
        <button type="button" onClick={action.run}>
          {action.label}
        </button>
      ) : null}
      {children}
    </li>
  );
}

/**
 * A host's messages, read in place (get_conversation through the host, the same caller as the model's): no round trip through the
 * conversation to read them; answering them is asked there, where the person agrees to what is sent. A conversation the person
 * was reading when the view was left (`reading`, kept by the host) is read again.
 */
function UnreadItem({
  conversation,
  host,
  reading,
  clock,
  zone,
}: {
  conversation: { conversationId: string; listingTitle?: string; unread: number };
  host: TripHost;
  reading: string[];
  clock: (instant: string, timeZone: string) => string | null;
  zone: string;
}) {
  const { t } = host;
  const id = conversation.conversationId;
  const title = conversation.listingTitle || '';
  const [found, setFound] = useState<Conversation | null>(() => threads.get(id) ?? null);
  const thread = useRef<HTMLDivElement>(null);
  const focusing = useRef(false);
  const kept = reading.includes(id);
  useEffect(() => {
    if (found || !kept || reads.has(id)) return;
    reads.add(id);
    void host.call<Conversation>('get_conversation', { conversationId: id }).then(answer => {
      reads.delete(id);
      if (!answer) return;
      threads.set(id, answer);
      setFound(answer);
    });
  }, [id, kept]);
  useEffect(() => {
    if (!found || !focusing.current) return;
    focusing.current = false;
    thread.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [found]);
  const all = found && Array.isArray(found.messages) ? found.messages : [];
  const last = all.slice(-5);
  return (
    <li data-unread={id}>
      <span>{t.unread(Number(conversation.unread), title)}</span>
      <button
        type="button"
        data-read={id}
        onClick={async () => {
          const answer = await host.call<Conversation>('get_conversation', { conversationId: id });
          if (!answer) return host.ask(t.readAsk(title), { conversationId: id });
          threads.set(id, answer);
          host.remember({ reading: [...threads.keys()] });
          focusing.current = true;
          setFound(answer);
        }}
      >
        {t.read}
      </button>
      <div class="thread" data-thread={id} ref={thread}>
        {found ? (
          <>
            {last.length ? (
              <ol class="messages">
                {last.map(each => (
                  <li class={each.senderId === found.hostId ? 'from-host' : 'from-me'}>
                    <b>{`${each.senderId === found.hostId ? t.host : t.you} · ${clock(each.sentAt, zone) || ''}`}</b>
                    <p>{String(each.text || '')}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p class="muted">{t.noMessages}</p>
            )}
            <p class="actions">
              <button
                type="button"
                data-reply={id}
                onClick={() => void host.ask(t.replyAsk(title), { conversationId: id })}
              >
                {t.reply}
              </button>
              <button
                type="button"
                data-hide={id}
                onClick={() => {
                  threads.delete(id);
                  host.remember({ reading: [...threads.keys()] });
                  setFound(null);
                }}
              >
                {t.hide}
              </button>
            </p>
          </>
        ) : null}
      </div>
    </li>
  );
}

/** Tonight's or tomorrow's lodging: its arrival time in its zone, its instructions and the host's tips folded, the arrival to confirm. */
function Lodging({
  stay,
  title,
  host,
  clock,
  zone,
}: {
  stay: TripStay | null | undefined;
  title: string;
  host: TripHost;
  clock: (instant: string, timeZone: string) => string | null;
  zone: string;
}) {
  const { t } = host;
  if (!stay) return null;
  const arrives = stay.arrivesAt ? clock(stay.arrivesAt, stay.timeZone || zone) : null;
  return (
    <section class="lodging" data-stay={stay.bookingId}>
      <h3>{title}</h3>
      <p>
        <b>{stay.listingTitle || ''}</b>
        {arrives && stay.arrivingToday !== false ? <span class="muted">{` · ${t.arrivesFrom(arrives)}`}</span> : null}
      </p>
      {stay.instructions ? (
        <details data-keep={`instructions-${stay.bookingId}`}>
          <summary>{t.instructions}</summary>
          <p>{stay.instructions}</p>
        </details>
      ) : null}
      {stay.localTips ? (
        <details data-tips="" data-keep={`tips-${stay.bookingId}`}>
          <summary>{t.tips}</summary>
          <p>{stay.localTips}</p>
        </details>
      ) : null}
      {stay.confirmable ? (
        <p class="actions">
          <button
            type="button"
            data-confirm={stay.bookingId}
            onClick={() => void host.ask(t.confirmAsk(stay.listingTitle || ''), { bookingId: stay.bookingId })}
          >
            {t.confirm}
          </button>
        </p>
      ) : null}
    </section>
  );
}

/**
 * The « Maintenant » card of a trip under way (ADR 188): where the trip is at this hour — the weather and the sun, what is left
 * to settle first, tonight's and tomorrow's lodgings, the day's programme. Each action is asked in the conversation, a route
 * opened by the host, a host's messages read in place; the card writes nothing (ADR 171). The day and the hour are the server's.
 */
export function TripNowCard({ now, host }: { now: TripNow; host: TripHost }) {
  const { t } = host;
  const zone = now.timeZone || 'UTC';
  const clock = clockOf(host, now.today);
  const reading: string[] = Array.isArray(host.state.reading) ? host.state.reading : [];
  const weather = now.weather && Array.isArray(now.weather.days) ? now.weather : null;
  const day = weather ? weather.days.find(each => each.day === now.today) || weather.days[0] : null;
  const hours = weather && Array.isArray(weather.hours) ? weather.hours.slice(0, 8) : [];
  const current = hours[0];
  const sky = day ? (
    <div class="sky" data-weather="">
      <span class="temp">
        <IconSvg path={skyPath(SKY_OF[(current || day).sky])} />
        {`${Math.round(current ? current.temperatureC : day.maxC)} °C`}
      </span>
      <span>{t.skies[(current || day).sky] || ''}</span>
      <span class="muted">{t.range(Math.round(day.minC), Math.round(day.maxC))}</span>
      {day.sunrise ? (
        <span class="muted" title={t.sunrise} data-sunrise="">
          <IconSvg path={skyPath('sunrise')} />
          {day.sunrise}
        </span>
      ) : null}
      {day.sunset ? (
        <span class="muted" title={t.sunset} data-sunset="">
          <IconSvg path={skyPath('sunset')} />
          {day.sunset}
        </span>
      ) : null}
    </div>
  ) : (
    <p class="muted">{t.weatherMissing}</p>
  );
  const strip = hours.length ? (
    <ul class="hours" aria-label={weather!.place ? t.weatherAt(weather!.place) : t.nowTitle}>
      {hours.map(hour => (
        <li title={t.skies[hour.sky] || ''}>
          <span class="muted">{String(hour.time).slice(11, 16)}</span>
          <IconSvg path={skyPath(SKY_OF[hour.sky])} />
          <b>{`${Math.round(hour.temperatureC)}°`}</b>
          {typeof hour.rainChance === 'number' && hour.rainChance >= 30 ? (
            <span class="rain">{`${hour.rainChance} %`}</span>
          ) : null}
        </li>
      ))}
    </ul>
  ) : null;

  const payments = Array.isArray(now.payments) ? now.payments : [];
  const messages = Array.isArray(now.messages) ? now.messages : [];
  const problems = Array.isArray(now.problems) ? now.problems : [];
  const settle = [
    ...payments.map(payment => (
      <Item
        key={`pay-${payment.bookingId}`}
        text={t.payDue(
          payment.listingTitle || '',
          host.money(Number(payment.amount), payment.currency),
          payment.dueBy ? clock(payment.dueBy, zone) : null,
        )}
        action={{
          label: t.pay,
          run: () => void host.ask(t.payAsk(payment.listingTitle || ''), { bookingId: payment.bookingId }),
        }}
        data-pay={payment.bookingId}
      />
    )),
    ...messages.map(conversation => (
      <UnreadItem
        key={`unread-${conversation.conversationId}`}
        conversation={conversation}
        host={host}
        reading={reading}
        clock={clock}
        zone={zone}
      />
    )),
    ...problems.map((problem, i) =>
      problem.kind === 'visitToBook' ? (
        <Item
          key={`problem-${i}`}
          text={t.toBook(problem.title || '', problem.time)}
          action={{ label: t.book, run: () => void host.ask(t.bookAsk(problem.title || '', host.long(problem.day))) }}
          data-problem={problem.kind}
        />
      ) : t.problem[problem.kind] ? (
        <Item
          key={`problem-${i}`}
          text={t.problem[problem.kind](host.long(problem.day), problem.place || '')}
          data-problem={problem.kind}
        />
      ) : null,
    ),
  ].filter(Boolean);

  const today = (Array.isArray(now.visits) ? now.visits : []).filter(visit => visit && visit.title);
  return (
    <section class="now-card" data-now-card="" aria-label={t.nowTitle}>
      <h2>
        {t.nowTitle}
        <small>{t.nowAt(host.long(now.today), now.localTime)}</small>
        {/* Where the host offers it, the card stays on screen beside the conversation (picture in picture). */}
        {host.displayModes.includes('pip') && host.displayMode !== 'pip' ? (
          <button type="button" class="pip" data-pip="" onClick={() => void host.fullscreen('pip')}>
            {t.pip}
          </button>
        ) : null}
      </h2>
      {sky}
      {strip}
      {settle.length ? (
        <section class="todo" data-settle="">
          <h3>{t.toSettle}</h3>
          <ul class="items">{settle}</ul>
        </section>
      ) : null}
      {now.departure ? (
        <section class="lodging" data-departure={now.departure.bookingId}>
          <h3>{t.leavingTitle}</h3>
          <p>{t.leaving(now.departure.listingTitle || '', now.departure.leaveBefore)}</p>
        </section>
      ) : null}
      <Lodging
        key={`tonight-${now.stay?.bookingId}`}
        stay={now.stay}
        title={t.tonight}
        host={host}
        clock={clock}
        zone={zone}
      />
      <Lodging
        key={`tomorrow-${now.nextStay?.bookingId}`}
        stay={now.nextStay}
        title={t.tomorrow}
        host={host}
        clock={clock}
        zone={zone}
      />
      <section class="program">
        <h3>{t.program}</h3>
        {today.some(visit => !visit.past) ? (
          <ul class="items">
            {today.map(visit => {
              const where = (visit.place && visit.place.name) || visit.title;
              return (
                <li class={visit.past ? 'past' : ''} data-now-visit={visit.id}>
                  <span>
                    <b>{visit.time || t.allDay}</b>
                    {` ${visit.title}`}
                  </span>
                  {!visit.past && typeof visit.route === 'string' ? (
                    <button
                      type="button"
                      class="route-link"
                      title={t.routeTo(where)}
                      aria-label={t.routeTo(where)}
                      onClick={() => void host.open(visit.route!)}
                    >
                      <IconSvg path={ROUTE_ICON} />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p class="muted">{t.nothingLeft}</p>
        )}
        <p class="actions">
          {typeof now.dayRoute === 'string' ? (
            <button type="button" data-now-route="" onClick={() => void host.open(now.dayRoute!)}>
              {t.dayRound}
            </button>
          ) : null}
          {now.nextStage &&
          typeof now.nextStage.route === 'string' &&
          (now.departure || now.nextStage.checkIn === nextDay(now.today)) ? (
            <button type="button" onClick={() => void host.open(now.nextStage!.route!)}>
              {t.toNext(now.nextStage.place.name)}
            </button>
          ) : null}
        </p>
      </section>
    </section>
  );
}
