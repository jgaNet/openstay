import { ExecutionContext } from '@Architecture/Application';

import {
  OutsideCalendarAnsweringAgainEvent,
  OutsideCalendarStoppedAnsweringEvent,
} from '@Contexts/Booking/Domain/Calendar/CalendarEvents';

import { OutsideCalendarAnsweringAgainHandler } from './OutsideCalendarAnsweringAgainHandler';
import { OutsideCalendarStoppedAnsweringHandler } from './OutsideCalendarStoppedAnsweringHandler';

function context() {
  const published: { name: string; payload: unknown }[] = [];
  const ctx = {
    afterCommit: (callback: () => void) => callback(),
    eventBus: { publish: (event: { name: string; payload: unknown }) => published.push(event) },
  } as unknown as ExecutionContext;
  return { ctx, published };
}

const payload = {
  id: 'outage-1',
  listingId: 'listing-1',
  hostId: 'host-1',
  url: 'https://a.test/a.ics',
  reason: 'unreachable' as const,
};

describe('Booking tells the other contexts of an outside calendar’s health (the calendar-sync-health storm)', () => {
  it('publishes that a calendar stopped answering, in Booking’s words, under the outage’s id', async () => {
    const { ctx, published } = context();
    const stopped = OutsideCalendarStoppedAnsweringEvent.set({ ...payload, lastAnsweredAt: null });

    expect((await new OutsideCalendarStoppedAnsweringHandler().execute(stopped, ctx)).isSuccess()).toBe(true);
    expect(published.map(each => [each.name, each.payload])).toEqual([
      ['OutsideCalendarStoppedAnsweringIntegrationEvent', { ...payload, lastAnsweredAt: null }],
    ]);
  });

  it('publishes that a calendar answers again, with when it answered', async () => {
    const { ctx, published } = context();
    const again = OutsideCalendarAnsweringAgainEvent.set({
      ...payload,
      id: 'again-1',
      lastAnsweredAt: '2027-03-01T18:00:00.000Z',
    });

    expect((await new OutsideCalendarAnsweringAgainHandler().execute(again, ctx)).isSuccess()).toBe(true);
    expect(published.map(each => [each.name, each.payload])).toEqual([
      [
        'OutsideCalendarAnsweringAgainIntegrationEvent',
        { ...payload, id: 'again-1', lastAnsweredAt: '2027-03-01T18:00:00.000Z' },
      ],
    ]);
  });
});
