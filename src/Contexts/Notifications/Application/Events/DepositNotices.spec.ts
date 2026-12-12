import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { DepositHoldFailedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DepositIntegrationEvents';

import { DepositHoldFailedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/DepositHoldFailedIntegrationEventHandler';
import { DepositNoticeOwing } from '@Contexts/Notifications/Domain/DepositNotice/DepositNoticeOwing';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

const fact = {
  depositId: 'dep-1',
  bookingId: 'booking-1',
  travellerId: 'traveller-1',
  hostId: 'host-1',
  amount: 50000,
  currency: 'EUR',
  reason: 'card_declined',
  attempt: 1,
};

describe('a deposit the provider could not hold owes its traveller and its host one notice each (the event-venues storm)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let bus: InMemoryEventBus;
  let failed: DepositHoldFailedIntegrationEventHandler;

  const context = () =>
    new ExecutionContext({
      traceId: 'deposit-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    failed = new DepositHoldFailedIntegrationEventHandler(
      new DepositNoticeOwing(notices, {
        languageOf: async (accountId: string) => (accountId === 'host-1' ? 'fr' : 'en'),
      }),
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('tells each side in their language once per failed hold, and again when a hold asked again fails', async () => {
    for (let time = 0; time < 2; time++) {
      await failed.handle(bus.publish(DepositHoldFailedIntegrationEvent.set(fact), context()));
    }
    await failed.handle(bus.publish(DepositHoldFailedIntegrationEvent.set({ ...fact, attempt: 2 }), context()));

    const body = { bookingId: 'booking-1', amount: 50000, currency: 'EUR' };
    expect((await notices.findOwed()).map(notice => notice.body)).toEqual([
      { kind: 'deposit-hold-failed', accountId: 'traveller-1', ...body, side: 'traveller', lang: 'en' },
      { kind: 'deposit-hold-failed', accountId: 'host-1', ...body, side: 'host', lang: 'fr' },
      { kind: 'deposit-hold-failed', accountId: 'traveller-1', ...body, side: 'traveller', lang: 'en' },
      { kind: 'deposit-hold-failed', accountId: 'host-1', ...body, side: 'host', lang: 'fr' },
    ]);
  });
});
