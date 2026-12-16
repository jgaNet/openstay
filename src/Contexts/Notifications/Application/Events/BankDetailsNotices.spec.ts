import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { BankDetailsChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { BankDetailsChangedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BankDetailsChangedIntegrationEventHandler';
import { BankDetailsNoticeOwing } from '@Contexts/Notifications/Domain/BankDetailsNotice/BankDetailsNoticeOwing';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';
import { noticeEmail, recipientOf } from '@Contexts/Notifications/Infrastructure/NoticeEmails';
import { pushMessageOf } from '@Contexts/Notifications/Infrastructure/WebPushNoticePush';

describe('a change of IBAN owes its host one notice (ADR 156)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let bus: InMemoryEventBus;
  let handler: BankDetailsChangedIntegrationEventHandler;

  const context = () =>
    new ExecutionContext({
      traceId: 'bank-details-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    handler = new BankDetailsChangedIntegrationEventHandler(
      new BankDetailsNoticeOwing(notices, { languageOf: async () => 'fr' }),
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('in the host’s language, once per change however often the fact is delivered, and one per change', async () => {
    const fact = { changeId: 'change-1', hostId: 'host-1', ibanEnding: '5432', changedAt: '2027-03-01T10:00:00.000Z' };
    for (let time = 0; time < 2; time++) {
      await handler.handle(bus.publish(BankDetailsChangedIntegrationEvent.set(fact), context()));
    }
    await handler.handle(
      bus.publish(
        BankDetailsChangedIntegrationEvent.set({ ...fact, changeId: 'change-2', ibanEnding: '3000' }),
        context(),
      ),
    );

    const owed = await notices.findOwed();
    expect(owed.map(notice => [notice._id.value, notice.body])).toEqual([
      [
        'bank-details-change-1',
        { kind: 'bank-details-changed', accountId: 'host-1', ibanEnding: '5432', at: fact.changedAt, lang: 'fr' },
      ],
      [
        'bank-details-change-2',
        { kind: 'bank-details-changed', accountId: 'host-1', ibanEnding: '3000', at: fact.changedAt, lang: 'fr' },
      ],
    ]);
  });
});

describe('the notice of a change of IBAN, as it is sent', () => {
  const notice = (lang: string) => ({
    id: 'bank-details-change-1',
    kind: 'bank-details-changed' as const,
    accountId: 'host-1',
    ibanEnding: '5432',
    at: '2027-03-01T10:00:00.000Z',
    lang,
  });

  it('says the change and the new IBAN’s last four characters, never more, in French and in English', () => {
    const fr = noticeEmail(notice('fr'), 'https://akoste.example');
    expect(fr.subject).toBe('Votre IBAN a été changé');
    expect(fr.text).toContain('se termine par 5432');
    expect(fr.text).toContain('https://akoste.example/support/');
    const en = noticeEmail(notice('en'), 'https://akoste.example');
    expect(en.subject).toBe('Your IBAN was changed');
    expect(en.text).toContain('ends in 5432');
    expect(recipientOf(notice('en'))).toEqual({ accountId: 'host-1' });
  });

  it('is pushed to the host’s devices too', () => {
    expect(pushMessageOf(notice('en'), 'https://akoste.example')).toMatchObject({
      title: 'IBAN changed',
      url: 'https://akoste.example/en/support/',
    });
    expect(pushMessageOf(notice('fr'), 'https://akoste.example')).toMatchObject({ title: 'IBAN changé' });
  });
});
