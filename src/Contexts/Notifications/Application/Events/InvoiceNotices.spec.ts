import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import {
  InvoiceAwaitingHostIntegrationEvent,
  InvoiceIssuedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/InvoiceIntegrationEvents';

import { InvoiceAwaitingHostIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/InvoiceAwaitingHostIntegrationEventHandler';
import { InvoiceIssuedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/InvoiceIssuedIntegrationEventHandler';
import { InvoiceNoticeOwing } from '@Contexts/Notifications/Domain/InvoiceNotice/InvoiceNoticeOwing';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

const fact = { invoiceId: 'inv-1', bookingId: 'booking-1', hostId: 'host-1', travellerId: 'traveller-1' };

describe('an invoice owes its host, then its traveller, one notice each (ADR 149)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let bus: InMemoryEventBus;
  let awaiting: InvoiceAwaitingHostIntegrationEventHandler;
  let issued: InvoiceIssuedIntegrationEventHandler;

  const context = () =>
    new ExecutionContext({
      traceId: 'invoice-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    const owing = new InvoiceNoticeOwing(notices, {
      languageOf: async (accountId: string) => (accountId === 'host-1' ? 'fr' : 'en'),
    });
    awaiting = new InvoiceAwaitingHostIntegrationEventHandler(owing);
    issued = new InvoiceIssuedIntegrationEventHandler(owing);
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('tells the host in their language that it waits, and the traveller in theirs that it was issued, once each', async () => {
    for (let time = 0; time < 2; time++) {
      await awaiting.handle(bus.publish(InvoiceAwaitingHostIntegrationEvent.set(fact), context()));
      await issued.handle(bus.publish(InvoiceIssuedIntegrationEvent.set({ ...fact, number: '2026-0001' }), context()));
    }

    expect((await notices.findOwed()).map(notice => notice.body)).toEqual([
      { kind: 'invoice-awaiting-host', hostId: 'host-1', bookingId: 'booking-1', lang: 'fr' },
      { kind: 'invoice-issued', accountId: 'traveller-1', bookingId: 'booking-1', number: '2026-0001', lang: 'en' },
    ]);
  });
});
