import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';

import { INoticeService, NoticeOffered, NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { NoticeDelivery } from '@Contexts/Notifications/Application/NoticeDelivery';
import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

/** A service that answers each offer with the next answer of the script, and accepts once the script is spent. */
class ScriptedService implements INoticeService {
  readonly offers: NoticeToSend[] = [];

  constructor(private readonly answers: boolean[]) {}

  async send(notice: NoticeToSend): Promise<NoticeOffered> {
    this.offers.push({ ...notice });
    return (this.answers.shift() ?? true)
      ? { accepted: true }
      : { accepted: false, why: '535 5.7.1 Authentication failed' };
  }
}

const booking = { kind: 'booking-confirmed' as const, hostId: 'host-1', bookingId: 'booking-1' };

describe('a booking owes its host one notice, offered until the service accepts it', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let owing: NoticeOwing;
  let bus: InMemoryEventBus;

  let warnings: { message: string; meta?: Record<string, unknown> }[];
  const logger = {
    info: () => undefined,
    debug: () => undefined,
    error: () => undefined,
    warn: (message: string, meta?: Record<string, unknown>) => warnings.push({ message, meta }),
  };
  const context = () =>
    new ExecutionContext({
      traceId: 'notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
      logger,
    });

  beforeEach(async () => {
    warnings = [];
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    owing = new NoticeOwing(notices, new PostgresNoticePreferences(database), { languageOf: async () => 'en' });
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('owes one notice per booking, however often the fact about it arrives', async () => {
    const first = await owing.owe(booking);
    const again = await owing.owe(booking);

    expect(first.isSuccess()).toBe(true);
    expect(first.data?.body).toEqual({
      kind: 'booking-confirmed',
      hostId: 'host-1',
      bookingId: 'booking-1',
      lang: 'en',
    });
    expect(again.isSuccess()).toBe(true);
    expect(again.data).toBeNull();
    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('offers a refused notice again under the same id, and never offers an accepted one', async () => {
    const service = new ScriptedService([false, false, true]);
    const delivery = new NoticeDelivery(notices, service, () => new Date('2026-12-08T10:00:00Z'));
    await owing.owe(booking);

    await delivery.deliverOwed(context());
    await delivery.deliverOwed(context());
    await delivery.deliverOwed(context());
    await delivery.deliverOwed(context());

    expect(service.offers).toHaveLength(3);
    expect(new Set(service.offers.map(offer => offer.id)).size).toBe(1);
    expect(service.offers[0]).toEqual({
      id: service.offers[0].id,
      kind: 'booking-confirmed',
      hostId: 'host-1',
      bookingId: 'booking-1',
      lang: 'en',
    });
    expect(await notices.findOwed()).toHaveLength(0);
  });

  it('logs why the service refused, once a round for each reason, with the ids it kept and no address', async () => {
    const service = new ScriptedService([false, false]);
    const delivery = new NoticeDelivery(notices, service, () => new Date('2026-12-08T10:00:00Z'));
    await owing.owe(booking);
    await owing.owe({ ...booking, bookingId: 'booking-2' });

    await delivery.deliverOwed(context());

    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toBe(
      '2 notice(s) not accepted by the notice service, offered again: 535 5.7.1 Authentication failed',
    );
    expect(new Set(warnings[0].meta?.notices as string[])).toEqual(new Set(service.offers.map(offer => offer.id)));

    await delivery.deliverOwed(context());
    expect(warnings).toHaveLength(1);
  });

  it('keeps an accepted notice accepted when it is read back', async () => {
    const service = new ScriptedService([true]);
    await owing.owe(booking);

    await new NoticeDelivery(notices, service, () => new Date('2026-12-08T10:00:00Z')).deliverOwed(context());

    const notice = await notices.findById(service.offers[0].id);
    expect(notice?.isAccepted).toBe(true);
    expect(notice?.toSnapshot().version).toBe(2);
  });
});
