import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { TellingGivenUpIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { TellingGivenUpIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/TellingGivenUpIntegrationEventHandler';
import { TellingGivenUpNoticeOwing } from '@Contexts/Notifications/Domain/ChannelNotice/TellingGivenUpNoticeOwing';
import { noticeEmail } from '@Contexts/Notifications/Infrastructure/NoticeEmails';
import { notificationWordsOf } from '@Contexts/Notifications/Infrastructure/NotificationWording';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

const fact = {
  connectionId: 'conn-1',
  establishmentId: 'est-1',
  organisationId: 'org-1',
  bookingId: 'booking-12345678',
  subject: 'reservation' as const,
  at: '2027-03-04T10:00:00.000Z',
};

describe('a booking whose telling to the channel manager was given up owes the organisation’s owner and managers one notice (ADR 183)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let bus: InMemoryEventBus;
  let givenUp: TellingGivenUpIntegrationEventHandler;

  const context = () =>
    new ExecutionContext({
      traceId: 'telling-given-up-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    givenUp = new TellingGivenUpIntegrationEventHandler(
      new TellingGivenUpNoticeOwing(notices, {
        languageOf: async (accountId: string) => (accountId === 'owner-1' ? 'fr' : 'en'),
      }),
      { idsOf: async organisationId => (organisationId === 'org-1' ? ['owner-1', 'manager-1'] : []) },
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('tells the owner and each manager once, in their language, and nobody of an organisation Accounts does not know', async () => {
    for (let time = 0; time < 2; time++) {
      await givenUp.handle(bus.publish(TellingGivenUpIntegrationEvent.set(fact), context()));
    }
    await givenUp.handle(
      bus.publish(TellingGivenUpIntegrationEvent.set({ ...fact, organisationId: 'org-gone' }), context()),
    );

    const body = { establishmentId: 'est-1', bookingId: 'booking-12345678', subject: 'reservation' };
    expect((await notices.findOwed()).map(notice => notice.body)).toEqual([
      { kind: 'telling-given-up', accountId: 'owner-1', ...body, lang: 'fr' },
      { kind: 'telling-given-up', accountId: 'manager-1', ...body, lang: 'en' },
    ]);
  });

  it('says what was not passed on, and to do it by hand, in the inbox and by email', () => {
    const notice = {
      id: 'n-1',
      kind: 'telling-given-up' as const,
      accountId: 'owner-1',
      establishmentId: 'est-1',
      bookingId: 'booking-12345678',
      subject: 'change' as const,
      lang: 'fr',
    };
    expect(notificationWordsOf(notice)).toEqual({
      title: 'Réservation non transmise',
      body: 'Un changement de dates n’a pas pu être transmis à votre gestionnaire de canaux\u00A0: faites-le à la main.',
      url: '/hotels/',
    });
    const email = noticeEmail(notice, 'https://akoste.example');
    expect(email.subject).toBe('Une réservation n’a pas pu être transmise à votre gestionnaire de canaux');
    expect(email.text).toContain('le changement de dates de la réservation booking-');
    expect(email.text).toContain('https://akoste.example/hotels/');

    expect(notificationWordsOf({ ...notice, subject: 'cancellation', lang: 'en' })?.body).toBe(
      'A cancellation could not be passed on to your channel manager: do it there by hand.',
    );
  });
});
