import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { FeatureReservationEndingIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ActivationIntegrationEvents';

import { FeatureReservationEndingIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/FeatureReservationEndingIntegrationEventHandler';
import { FeatureReservationEndingNoticeOwing } from '@Contexts/Notifications/Domain/ActivationNotice/FeatureReservationEndingNoticeOwing';
import { noticeEmail } from '@Contexts/Notifications/Infrastructure/NoticeEmails';
import { notificationWordsOf } from '@Contexts/Notifications/Infrastructure/NotificationWording';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

const fact = {
  feature: 'group-quotes',
  description: 'Quotes for groups',
  beneficiaries: [
    { kind: 'organisation' as const, id: 'org-1' },
    { kind: 'account' as const, id: 'solo-1' },
    { kind: 'account' as const, id: 'manager-1' },
  ],
  until: '2027-03-04T00:00:00.000Z',
  at: '2027-02-02T10:00:00.000Z',
};

describe('a reservation that ends within thirty days owes each account it names, and each organisation’s owner and managers, one notice', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let bus: InMemoryEventBus;
  let ending: FeatureReservationEndingIntegrationEventHandler;

  const context = () =>
    new ExecutionContext({
      traceId: 'feature-reservation-ending-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    ending = new FeatureReservationEndingIntegrationEventHandler(
      new FeatureReservationEndingNoticeOwing(notices, {
        languageOf: async (accountId: string) => (accountId === 'owner-1' ? 'fr' : 'en'),
      }),
      { idsOf: async organisationId => (organisationId === 'org-1' ? ['owner-1', 'manager-1'] : []) },
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('tells each once, in their language, an account named twice once, and again for an end extended', async () => {
    for (let time = 0; time < 2; time++) {
      await ending.handle(bus.publish(FeatureReservationEndingIntegrationEvent.set(fact), context()));
    }

    const body = { feature: 'group-quotes', description: 'Quotes for groups', until: fact.until };
    expect((await notices.findOwed()).map(notice => notice.body)).toEqual([
      { kind: 'feature-reservation-ending', accountId: 'owner-1', ...body, lang: 'fr' },
      { kind: 'feature-reservation-ending', accountId: 'manager-1', ...body, lang: 'en' },
      { kind: 'feature-reservation-ending', accountId: 'solo-1', ...body, lang: 'en' },
    ]);

    const extended = {
      ...fact,
      beneficiaries: [{ kind: 'account' as const, id: 'solo-1' }],
      until: '2027-05-04T00:00:00.000Z',
    };
    await ending.handle(bus.publish(FeatureReservationEndingIntegrationEvent.set(extended), context()));
    expect(
      (await notices.findOwed())
        .map(notice => notice.body as { accountId: string; until: string })
        .map(body => [body.accountId, body.until]),
    ).toContainEqual(['solo-1', '2027-05-04T00:00:00.000Z']);
  });

  it('says the feature and the day it opens to everyone, in the inbox and by email, in French and in English', () => {
    const notice = {
      id: 'n-1',
      kind: 'feature-reservation-ending' as const,
      accountId: 'owner-1',
      feature: 'group-quotes',
      description: 'Quotes for groups',
      until: '2027-03-04T00:00:00.000Z',
      lang: 'en',
    };
    expect(notificationWordsOf(notice)).toEqual({
      title: 'Reservation ending soon',
      body: '“Quotes for groups” opens to everyone on 4 March 2027.',
      url: '/en/features/#mine',
    });
    const email = noticeEmail(notice, 'https://akoste.example');
    expect(email.subject).toBe('Your reservation of “Quotes for groups” ends on 4 March 2027');
    expect(email.text).toContain('To extend your reservation, write to us before then.');
    // The button opens the page of the reservations the account benefits from.
    expect(email.text).toContain('https://akoste.example/en/features/#mine');

    const fr = noticeEmail({ ...notice, lang: 'fr' }, 'https://akoste.example');
    expect(fr.subject).toContain('se termine le 4 mars 2027');
    expect(fr.text).toContain('ouverte à toute la communauté Akoste');
    expect(notificationWordsOf({ ...notice, lang: 'fr' })?.title).toBe('Réservation bientôt terminée');
  });
});
