import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import {
  OutsideCalendarAnsweringAgainIntegrationEvent,
  OutsideCalendarStoppedAnsweringIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ListingCalendarIntegrationEvents';

import { OutsideCalendarAnsweringAgainIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/OutsideCalendarAnsweringAgainIntegrationEventHandler';
import { OutsideCalendarStoppedAnsweringIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/OutsideCalendarStoppedAnsweringIntegrationEventHandler';
import { OutsideCalendarNoticeOwing } from '@Contexts/Notifications/Domain/OutsideCalendarNotice/OutsideCalendarNoticeOwing';
import { noticeEmail } from '@Contexts/Notifications/Infrastructure/NoticeEmails';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';
import { pushMessageOf } from '@Contexts/Notifications/Infrastructure/WebPushNoticePush';

const URL = 'https://www.airbnb.test/calendar/ical/123.ics?s=secret';

/** Booking's facts, as the integration events carry them. */
const stopped = (id = 'outage-1') =>
  OutsideCalendarStoppedAnsweringIntegrationEvent.set({
    id,
    listingId: 'listing-1',
    hostId: 'host-1',
    url: URL,
    reason: 'notACalendar',
    lastAnsweredAt: '2027-03-01T06:00:00.000Z',
  });
const again = OutsideCalendarAnsweringAgainIntegrationEvent.set({
  id: 'again-1',
  listingId: 'listing-1',
  hostId: 'host-1',
  url: URL,
  reason: 'notACalendar',
  lastAnsweredAt: '2027-03-01T18:00:00.000Z',
});

describe('an outside calendar’s health owes its listing’s host one notice per fact (the calendar-sync-health storm)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let bus: InMemoryEventBus;
  let languageOf: (accountId: string) => Promise<string>;
  let stoppedHandler: OutsideCalendarStoppedAnsweringIntegrationEventHandler;
  let againHandler: OutsideCalendarAnsweringAgainIntegrationEventHandler;

  const context = () =>
    new ExecutionContext({
      traceId: 'outside-calendar-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    languageOf = async () => 'fr';
    const owing = new OutsideCalendarNoticeOwing(notices, { languageOf: accountId => languageOf(accountId) });
    stoppedHandler = new OutsideCalendarStoppedAnsweringIntegrationEventHandler(owing);
    againHandler = new OutsideCalendarAnsweringAgainIntegrationEventHandler(owing);
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('tells the host that the calendar stopped answering, under the outage’s id, in the host’s language', async () => {
    await stoppedHandler.handle(bus.publish(stopped(), context()));

    const owed = await notices.findOwed();
    expect(owed.map(notice => [notice._id.value, notice.body])).toEqual([
      [
        'outage-1',
        {
          kind: 'outside-calendar-stopped',
          hostId: 'host-1',
          listingId: 'listing-1',
          url: URL,
          reason: 'notACalendar',
          lastAnsweredAt: '2027-03-01T06:00:00.000Z',
          lang: 'fr',
        },
      ],
    ]);
  });

  it('tells it once, however often the fact is delivered', async () => {
    await stoppedHandler.handle(bus.publish(stopped(), context()));
    await stoppedHandler.handle(bus.publish(stopped(), context()));
    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('tells the host the calendar answers again, as a notice of its own, and a later outage again', async () => {
    languageOf = async () => 'en';
    await stoppedHandler.handle(bus.publish(stopped(), context()));
    await againHandler.handle(bus.publish(again, context()));
    await againHandler.handle(bus.publish(again, context()));
    await stoppedHandler.handle(bus.publish(stopped('outage-2'), context()));

    const owed = await notices.findOwed();
    expect(owed.map(notice => [notice._id.value, notice.body.kind, notice.body.lang])).toEqual([
      ['outage-1', 'outside-calendar-stopped', 'en'],
      ['again-1', 'outside-calendar-answering', 'en'],
      ['outage-2', 'outside-calendar-stopped', 'en'],
    ]);
    expect(owed[1].body).toMatchObject({ lastAnsweredAt: '2027-03-01T18:00:00.000Z' });
  });
});

describe('the outside calendar notices, worded (the calendar-sync-health storm)', () => {
  const body = {
    id: 'outage-1',
    hostId: 'host-1',
    listingId: 'listing-1',
    url: URL,
    lastAnsweredAt: '2027-03-01T06:00:00.000Z',
  };

  it('say what failed in words the host can act on, in French and in English, with the calendar and the host’s page', () => {
    const fr = noticeEmail(
      { ...body, kind: 'outside-calendar-stopped', reason: 'unreachable', lang: 'fr' },
      'https://openstay.test',
    );
    expect(fr.subject).toBe('Un calendrier lié à votre logement ne répond plus');
    expect(fr.text).toContain('ne répond pas, ou répond par une erreur');
    expect(fr.text).toContain('réservation sur demande');
    expect(fr.text).toContain(URL);
    expect(fr.text).toContain('https://openstay.test/host/#listing-1');

    const en = noticeEmail(
      { ...body, kind: 'outside-calendar-stopped', reason: 'notACalendar', lang: 'en', lastAnsweredAt: null },
      'https://openstay.test',
    );
    expect(en.subject).toBe('A calendar linked to your place stopped answering');
    expect(en.text).toContain('has never answered since you linked it');
    expect(en.text).toContain('not with a calendar file (iCalendar)');
    expect(en.text).toContain('https://openstay.test/en/host/#listing-1');

    const back = noticeEmail(
      { ...body, kind: 'outside-calendar-answering', reason: 'unreachable', lang: 'en' },
      'https://openstay.test',
    );
    expect(back.subject).toBe('A calendar linked to your place answers again');
  });

  it('are pushed, the end of an outage in place of its start', () => {
    const start = pushMessageOf(
      { ...body, kind: 'outside-calendar-stopped', reason: 'unreachable', lang: 'fr' },
      'https://openstay.test',
    );
    const end = pushMessageOf(
      { ...body, id: 'again-1', kind: 'outside-calendar-answering', reason: 'unreachable', lang: 'fr' },
      'https://openstay.test',
    );
    expect(start).toMatchObject({ title: 'Calendrier lié injoignable', url: 'https://openstay.test/host/#listing-1' });
    expect(end?.tag).toBe(start?.tag);
  });
});
