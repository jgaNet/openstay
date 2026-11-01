import { Result } from '@Architecture/Domain';
import { ExecutionContext, publishDomainEvents } from '@Architecture/Application';

import { IDeliveryRepository } from '@Contexts/Notifications/Domain/Delivery/Ports/IDeliveryRepository';
import { INoticeService } from '@Contexts/Notifications/Application/Ports/INoticeService';

/**
 * The scheduled sender (storm hot spot): each delivery that is due is sent to the service, and what the
 * service answered is written on it in a transaction of its own, once the attempt has ended — accepted,
 * never sent again; refused, due again a little later. A delivery still being sent is not sent beside
 * itself. A crash between the service's 2xx and the write sends the notice again, under the same id,
 * which the service recognises.
 */
export class NoticeSender {
  readonly #sending = new Set<string>();

  constructor(
    private readonly deliveries: IDeliveryRepository,
    private readonly service: INoticeService,
  ) {}

  /** Starts an attempt for every delivery due at `now`; resolves when they have all ended. */
  async sendDue(context: ExecutionContext, now: Date = new Date()): Promise<void> {
    const due = (await this.deliveries.dueAt(now)).filter(delivery => !this.#sending.has(delivery._id.value));
    await Promise.all(due.map(delivery => this.attempt(delivery._id.value, context.forReaction())));
  }

  private async attempt(deliveryId: string, context: ExecutionContext): Promise<void> {
    this.#sending.add(deliveryId);
    try {
      const delivery = await this.deliveries.findById(deliveryId);
      if (!delivery || delivery.accepted) return;
      const accepted = await this.service.deliver(delivery.notice);
      const result = await context.withTransaction(async () => {
        const fresh = await this.deliveries.findById(deliveryId);
        if (!fresh || fresh.accepted) return Result.ok();
        const outcome = accepted ? fresh.accept() : fresh.refused();
        if (outcome.isFailure()) return outcome;
        const saved = await this.deliveries.save(fresh);
        if (saved.isFailure()) return saved;
        publishDomainEvents(fresh, context);
        return Result.ok();
      });
      if (result.isFailure()) {
        context.logger?.warn(`Notice ${deliveryId}: ${result.error.message}`, { traceId: context.traceId });
      }
    } finally {
      this.#sending.delete(deliveryId);
    }
  }
}
