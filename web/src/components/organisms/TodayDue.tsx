import { longDay } from '@web/lib/agenda';
import { S, words } from '@web/lib/akoste';
import { stayUrl } from '@web/lib/trip';
import type { Trip, TodoItem } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { pageLink } from '@web/stores/travellerToday';

/**
 * What is due first, the most prominent thing of the page: a payment before it lapses — its amount, its deadline and what happens
 * unpaid — paid on the booking's own page (BookingPayment); else a stage with nowhere to sleep, and the search on its dates. Nothing
 * due, nothing shown.
 */
export function TodayDue({ item, trip }: { item: TodoItem | null; trip: Trip }) {
  const W = todayWords();
  const locale = words().locale;
  if (!item) return null;
  if (item.kind === 'pay') {
    const amount = S().money(Number(item.amount), String(item.currency), locale);
    return (
      <section class="tt-due" id="due" aria-labelledby="due-title" data-due="pay">
        <div class="tt-due-text">
          <p class="tt-due-kicker">{W.due}</p>
          <h2 id="due-title">{W.payTitle(item.title)}</h2>
          <p>
            {item.action
              ? W.payAction(item.title)
              : W.payDetail(amount, item.dueBy ? S().when(item.dueBy, locale) : null)}
          </p>
        </div>
        <a class="pill-btn primary tt-due-go" href={pageLink('bookings/', {}, item.bookingId)} data-nav-keep>
          {item.action ? W.continuePay : W.pay(amount)}
        </a>
      </section>
    );
  }
  const stage = trip.stages.find(s => s.id === item.stageId);
  if (!stage) return null;
  return (
    <section class="tt-due" id="due" aria-labelledby="due-title" data-due="sleep">
      <div class="tt-due-text">
        <p class="tt-due-kicker">{W.due}</p>
        <h2 id="due-title">{W.sleepTitle(stage.place.name)}</h2>
        <p>{W.sleepDetail(longDay(item.day ?? stage.checkIn, locale))}</p>
      </div>
      <a class="pill-btn primary tt-due-go" href={stayUrl(stage)} data-nav-keep>
        {W.search}
      </a>
    </section>
  );
}
