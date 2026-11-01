import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';

import { INoticeService } from '@Contexts/Notifications/Application/Ports/INoticeService';
import {
  DeliverNoticesSweep,
  FIRST_RETRY_MS,
  NEXT_RETRY_MS,
} from '@Contexts/Notifications/Application/Sweeps/DeliverNoticesSweep';
import { Delivery, NoticeBody } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { IDeliveryRepository } from '@Contexts/Notifications/Domain/Delivery/Ports/IDeliveryRepository';

class MemoryDeliveries implements IDeliveryRepository {
  readonly rows = new Map<string, Delivery>();
  async findById(id: Id) {
    return this.rows.get(id.value);
  }
  async findByBooking(bookingId: string) {
    return [...this.rows.values()].find(row => row.bookingId === bookingId);
  }
  async findOwed() {
    return [...this.rows.values()].filter(row => !row.accepted);
  }
  async save(delivery: Delivery): Promise<IResult<unknown>> {
    this.rows.set(delivery.id.value, delivery);
    return Result.ok();
  }
}

const context = () => new ExecutionContext({ traceId: 't', auth: {}, eventBus: { publish: () => undefined } as never });

describe('DeliverNoticesSweep', () => {
  const setup = (answers: boolean[]) => {
    const deliveries = new MemoryDeliveries();
    const delivery = Delivery.create({ kind: 'booking-requested', hostId: 'h', bookingId: 'b' }).data!;
    deliveries.rows.set(delivery.id.value, delivery);
    const sent: NoticeBody[] = [];
    const service: INoticeService = {
      send: async body => {
        sent.push(body);
        return answers.shift() ?? true;
      },
    };
    let now = 0;
    const sweep = new DeliverNoticesSweep(deliveries, service, () => now);
    return { delivery, sent, sweep, advance: (ms: number) => (now += ms) };
  };

  it('sends the same body again, after the delays, until the service accepts, then never again', async () => {
    const { delivery, sent, sweep, advance } = setup([false, false, true]);
    const ctx = context();

    await sweep.run(ctx);
    expect(sent).toHaveLength(1);
    await sweep.run(ctx); // too early
    expect(sent).toHaveLength(1);
    advance(FIRST_RETRY_MS);
    await sweep.run(ctx);
    expect(sent).toHaveLength(2);
    advance(NEXT_RETRY_MS - 1);
    await sweep.run(ctx);
    expect(sent).toHaveLength(2);
    advance(1);
    await sweep.run(ctx);
    expect(sent).toHaveLength(3);
    expect(sent.every(body => body.id === delivery.id.value)).toBe(true);
    expect(delivery.accepted).toBe(true);

    advance(60_000);
    await sweep.run(ctx);
    expect(sent).toHaveLength(3);
  });

  it('treats a service that throws as a refusal', async () => {
    const deliveries = new MemoryDeliveries();
    const delivery = Delivery.create({ kind: 'booking-requested', hostId: 'h', bookingId: 'b' }).data!;
    deliveries.rows.set(delivery.id.value, delivery);
    const sweep = new DeliverNoticesSweep(deliveries, {
      send: async () => {
        throw new Error('down');
      },
    });
    await sweep.run(context());
    expect(delivery.accepted).toBe(false);
  });
});
