import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { EmailChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { EmailChangedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/EmailChangedIntegrationEventHandler';
import { PasswordNoticeOwing } from '@Contexts/Notifications/Domain/PasswordNotice/PasswordNoticeOwing';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';
import { recipientOf } from '@Contexts/Notifications/Infrastructure/NoticeEmails';

const fact = {
  id: 'change-1',
  accountId: 'account-1',
  previousEmail: 'old@example.com',
  email: 'new@example.com',
  at: '2027-06-02T10:00:00.000Z',
};

describe('a changed email owes the address it left one notice (ADR 155)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let bus: InMemoryEventBus;
  let handler: EmailChangedIntegrationEventHandler;

  const context = () =>
    new ExecutionContext({
      traceId: 'email-changed-notice',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    handler = new EmailChangedIntegrationEventHandler(
      new PasswordNoticeOwing(notices, { languageOf: async () => 'fr' }),
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('keeps the notice once, however many times the fact is told, and sends it to the old address', async () => {
    for (let time = 0; time < 2; time++) {
      await handler.handle(bus.publish(EmailChangedIntegrationEvent.set(fact), context()));
    }

    const owed = await notices.findOwed();
    expect(owed.map(notice => notice.body)).toEqual([
      {
        kind: 'email-changed',
        accountId: 'account-1',
        previousEmail: 'old@example.com',
        email: 'new@example.com',
        at: '2027-06-02T10:00:00.000Z',
        lang: 'fr',
      },
    ]);
    expect(recipientOf({ id: 'change-1', ...owed[0].body } as Parameters<typeof recipientOf>[0])).toEqual({
      accountId: 'account-1',
      address: 'old@example.com',
    });
  });
});
