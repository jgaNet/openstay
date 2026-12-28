import { longDay } from '@web/lib/agenda';
import { S, words } from '@web/lib/akoste';
import { stayUrl } from '@web/lib/trip';
import { budgetOf, type MyBooking, type TodoItem, type Trip, type TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { pageLink, useTravellerToday } from '@web/stores/travellerToday';

/** What a thing to do says, where it leads, and the word of its button. */
export function todoLine(item: TodoItem, trip: Trip): { text: string; detail: string | null; href: string } {
  const W = todayWords();
  const locale = words().locale;
  const day = (d: string | null | undefined) => (d ? longDay(d.slice(0, 10), locale) : '');
  const booking = pageLink('bookings/', {}, item.bookingId);
  switch (item.kind) {
    case 'pay': {
      const amount = S().money(Number(item.amount), String(item.currency), locale);
      return {
        text: item.action ? W.todo.payAction(item.title) : W.todo.pay(item.title, amount),
        detail: item.dueBy ? W.todoDetail.due(S().when(item.dueBy, locale)) : null,
        href: booking,
      };
    }
    case 'arrival':
      return { text: W.todo.arrival(item.title), detail: W.todoDetail.on(day(item.day)), href: booking };
    case 'stay':
      return { text: W.todo.stay(item.title), detail: W.todoDetail.stay, href: booking };
    case 'waiting':
      return {
        text: W.todo.waiting(item.title),
        detail: W.todoDetail.waiting(item.dueBy ? S().when(item.dueBy, locale) : null),
        href: booking,
      };
    case 'review':
      return { text: W.todo.review(item.title), detail: W.todoDetail.due(day(item.dueBy)), href: pageLink('review/', {}, item.bookingId) }; // prettier-ignore
    case 'sleep': {
      const stage = trip.stages.find(s => s.id === item.stageId);
      return {
        text: W.todo.sleep(item.title),
        detail: W.todoDetail.from(day(item.day)),
        href: stage ? stayUrl(stage) : pageLink('search/'),
      };
    }
    case 'nights':
      return { text: W.todo.nights(Number(item.count)), detail: W.todoDetail.from(day(item.day)), href: pageLink('trips/', {}, trip.id) }; // prettier-ignore
    case 'book':
      return { text: W.todo.book(item.title), detail: W.todoDetail.on(day(item.day)), href: pageLink('trips/', {}, trip.id) }; // prettier-ignore
    default:
      return {
        text: W.todo.messages(item.title),
        detail: W.todoDetail.unread(Number(item.count)),
        href: pageLink('messages/', {}, item.conversationId),
      };
  }
}

/**
 * What is the traveller's to do (« Avant de partir », then « À faire » once the trip is under way), the most urgent first, each with
 * the page that does it: a payment, an arrival to prepare or confirm, a stage with nowhere to sleep, a visit to book, a message to
 * answer, a review to give.
 */
export function TodayTodo({ items, trip, now }: { items: TodoItem[]; trip: Trip; now: TripNow }) {
  const W = todayWords();
  return (
    <section class="today-card tt-todo" id="todo" aria-labelledby="todo-title">
      <h2 id="todo-title">{now.phase === 'before' ? W.todoBefore : W.todoDuring}</h2>
      {items.length === 0 ? (
        <p class="today-none">{W.todoEmpty}</p>
      ) : (
        <ul class="tt-tasks">
          {items.map((item, i) => {
            const line = todoLine(item, trip);
            return (
              <li
                key={`${item.kind}-${item.bookingId ?? item.stageId ?? item.conversationId ?? i}`}
                data-todo={item.kind}
              >
                <span class="tt-task-text">
                  <strong>{line.text}</strong>
                  {line.detail && <span>{line.detail}</span>}
                </span>
                <a
                  class={`pill-btn${item.kind === 'pay' ? ' primary' : ''}`}
                  href={line.href}
                  data-nav-keep
                  aria-label={`${W.todoAction[item.kind]} · ${line.text}`}
                >
                  {W.todoAction[item.kind]}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The conversations with unread messages, each opened in the messages page, with the place it is about. */
export function TodayMessages({ trip, titleOf }: { trip: Trip; titleOf: (listingId: string) => string }) {
  const W = todayWords();
  const locale = words().locale;
  const conversations = useTravellerToday(state => state.conversations);
  // Whom the traveller may write to: the host of each stay of the trip booked on Akoste, with no conversation yet, once each.
  const talking = new Set(conversations.map(c => c.listingId));
  const hosts = trip.stages
    .map(stage => stage.booking)
    .filter((b): b is NonNullable<typeof b> => !!b && !b.cancelled && !!b.listingId && !talking.has(b.listingId))
    .filter((b, i, all) => all.findIndex(o => o.listingId === b.listingId) === i);
  return (
    <section class="today-card tt-messages" id="messages" aria-labelledby="messages-title">
      <h2 id="messages-title">{W.messagesTitle}</h2>
      {conversations.length === 0 && hosts.length === 0 ? (
        <p class="today-none">{W.messagesEmpty}</p>
      ) : (
        <ul class="tt-conversations">
          {conversations.map(c => (
            <li key={c.id} data-conversation={c.id}>
              <a href={pageLink('messages/', {}, c.id)} data-nav-keep>
                <strong>{titleOf(c.listingId)}</strong>
                <span class="muted">
                  {W.unread(c.unread)}
                  {c.lastMessageAt ? ` · ${S().when(c.lastMessageAt, locale)}` : ''}
                </span>
              </a>
            </li>
          ))}
          {hosts.map(b => (
            <li key={b.listingId} data-host={b.listingId}>
              <a href={pageLink('messages/', { listing: b.listingId as string, booking: b.id })} data-nav-keep>
                <strong>{b.listingTitle || titleOf(b.listingId as string)}</strong>
                <span class="muted">{W.writeToHost}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <a href={pageLink('messages/')} data-nav-keep>
        {W.allMessages} →
      </a>
    </section>
  );
}

/** What the trip's stays booked on Akoste cost: their total, what is paid, what is left; no commission on any of it. */
export function TodayBudget({ trip, bookings }: { trip: Trip; bookings: MyBooking[] }) {
  const W = todayWords();
  const locale = words().locale;
  const { lines, uncounted } = budgetOf(trip, bookings);
  const money = (minor: number, currency: string) => S().money(minor, currency, locale);
  return (
    <section class="today-card tt-budget" id="budget" aria-labelledby="budget-title">
      <h2 id="budget-title">{W.budgetTitle}</h2>
      {lines.length === 0 ? (
        <p class="today-none">{W.budgetEmpty}</p>
      ) : (
        lines.map(line => (
          <div key={line.currency} class="tt-budget-line" data-currency={line.currency}>
            <p class="tt-budget-total">
              <span>{W.budgetTotal}</span> <strong>{money(line.total, line.currency)}</strong>
            </p>
            <div
              class="tt-bar"
              role="img"
              aria-label={W.budgetBar(money(line.paid, line.currency), money(line.total, line.currency))}
            >
              <i style={{ width: `${line.total ? Math.round((line.paid / line.total) * 100) : 0}%` }} />
            </div>
            <p class="tt-budget-split">
              <span>
                {W.paid} · <strong>{money(line.paid, line.currency)}</strong>
              </span>
              <span>
                {W.remaining} · <strong>{money(line.remaining, line.currency)}</strong>
              </span>
            </p>
          </div>
        ))
      )}
      {uncounted > 0 && <p class="today-note">{W.budgetUncounted(uncounted)}</p>}
      <p class="today-note">{W.budgetNote}</p>
    </section>
  );
}

/** The traveller's passport: how many stamps their completed stays gave it. */
export function TodayPassport() {
  const W = todayWords();
  const stamps = useTravellerToday(state => state.stamps);
  if (stamps === null) return null;
  return (
    <section class="today-card tt-passport" id="passport" aria-labelledby="passport-title">
      <h2 id="passport-title">
        {W.passportTitle} · <span data-stamps={stamps}>{W.stamps(stamps)}</span>
      </h2>
      <p class="today-note">{W.passportHint}</p>
      <a href={pageLink('passport/')} data-nav-keep>
        {W.seePassport} →
      </a>
    </section>
  );
}
