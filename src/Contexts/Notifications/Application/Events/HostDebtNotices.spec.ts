import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { HostDebtIncurredIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { HostDebtIncurredIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/HostDebtIncurredIntegrationEventHandler';
import { HostDebtNoticeOwing } from '@Contexts/Notifications/Domain/HostDebtNotice/HostDebtNoticeOwing';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';
import { noticeEmail, recipientOf } from '@Contexts/Notifications/Infrastructure/NoticeEmails';
import { notificationWordsOf } from '@Contexts/Notifications/Infrastructure/NotificationWording';
import { pushMessageOf } from '@Contexts/Notifications/Infrastructure/WebPushNoticePush';

describe('a refund owed back by a host owes the host one notice (ADR 161)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let bus: InMemoryEventBus;
  let handler: HostDebtIncurredIntegrationEventHandler;

  const context = () =>
    new ExecutionContext({
      traceId: 'host-debt-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    handler = new HostDebtIncurredIntegrationEventHandler(
      new HostDebtNoticeOwing(notices, { languageOf: async () => 'fr' }),
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('in the host’s language, once per refund however often the fact is delivered', async () => {
    const fact = {
      movementId: 'movement-1',
      hostId: 'host-1',
      bookingId: 'booking-1',
      amount: 3000,
      currency: 'EUR',
      owed: 3000,
      incurredAt: '2027-03-01T10:00:00.000Z',
    };
    for (let time = 0; time < 2; time++) {
      await handler.handle(bus.publish(HostDebtIncurredIntegrationEvent.set(fact), context()));
    }

    const owed = await notices.findOwed();
    expect(owed.map(notice => [notice._id.value, notice.body])).toEqual([
      [
        'host-debt-movement-1',
        {
          kind: 'host-debt-incurred',
          accountId: 'host-1',
          bookingId: 'booking-1',
          amount: 3000,
          currency: 'EUR',
          owed: 3000,
          lang: 'fr',
        },
      ],
    ]);
  });
});

describe('the notice of a host’s debt, as it is sent', () => {
  const notice = (lang: string) => ({
    id: 'host-debt-movement-1',
    kind: 'host-debt-incurred' as const,
    accountId: 'host-1',
    bookingId: 'booking-1',
    amount: 3000,
    currency: 'EUR',
    owed: 4500,
    lang,
  });

  it('says what is deducted from the next payouts and what is owed in all, in French and in English, by email', () => {
    const fr = noticeEmail(notice('fr'), 'https://akoste.example');
    expect(fr.subject).toBe('Un remboursement sera retenu sur vos prochains reversements');
    expect(fr.text).toMatch(/30,00\s€/);
    expect(fr.text).toMatch(/45,00\s€ en tout/);
    expect(fr.text).toContain('https://akoste.example/host/payouts/');
    const en = noticeEmail(notice('en'), 'https://akoste.example');
    expect(en.subject).toBe('A refund will be deducted from your next payouts');
    expect(en.text).toContain('€30.00');
    expect(en.text).toContain('You owe €45.00 in all');
    expect(en.text).toContain('https://akoste.example/en/host/payouts/');
    expect(recipientOf(notice('en'))).toEqual({ accountId: 'host-1' });
  });

  it('is listed in the inbox, and not pushed', () => {
    expect(pushMessageOf(notice('en'), 'https://akoste.example')).toBeNull();
    expect(notificationWordsOf(notice('en'))).toMatchObject({ title: 'Refund to deduct', url: '/en/host/payouts/' });
    expect(notificationWordsOf(notice('fr'))).toMatchObject({ title: 'Remboursement à retenir' });
  });
});
