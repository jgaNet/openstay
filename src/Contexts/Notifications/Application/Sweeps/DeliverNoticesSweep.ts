import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { Id, IResult, Result } from '@Architecture/Domain';

import { INoticeService } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { IDeliveryRepository } from '@Contexts/Notifications/Domain/Delivery/Ports/IDeliveryRepository';

/** How long after a failed attempt ended the first retry is made, and each one after it, in milliseconds. */
export const FIRST_RETRY_MS = 500;
export const NEXT_RETRY_MS = 2000;

/**
 * The scheduled sender: every notice the service has not accepted is sent, with the same body, until it answers 2xx;
 * the acceptance is recorded in a transaction of its own. What is owed is in the database, so after a crash the sender
 * starts again from what is still owed. The schedule of retries is kept here, in memory: a restart sends at once, which
 * the service tolerates since it recognises a notice by its id. Not a command: no one asks for it.
 */
export class DeliverNoticesSweep {
  readonly #inFlight = new Set<string>();
  readonly #retryAt = new Map<string, { at: number; failures: number }>();
  #writes: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly deliveries: IDeliveryRepository,
    private readonly service: INoticeService,
    private readonly now: () => number = Date.now,
  ) {}

  /** Starts an attempt for every owed notice that is due and not being attempted; resolves when those attempts end. */
  async run(context: ExecutionContext): Promise<void> {
    const attempts: Promise<void>[] = [];
    for (const delivery of await this.deliveries.findOwed()) {
      const id = delivery.id.value;
      const retry = this.#retryAt.get(id);
      if (this.#inFlight.has(id) || (retry && retry.at > this.now())) continue;
      this.#inFlight.add(id);
      attempts.push(this.attempt(delivery.id, delivery.body(), context));
    }
    await Promise.all(attempts);
  }

  private async attempt(id: Id, body: Parameters<INoticeService['send']>[0], context: ExecutionContext): Promise<void> {
    try {
      const accepted = await this.service.send(body).catch(() => false);
      if (accepted) {
        const recorded = await this.serially(() => context.withTransaction(() => this.accept(id, context)));
        if (recorded.isSuccess()) {
          this.#retryAt.delete(id.value);
          return;
        }
      }
      const failures = (this.#retryAt.get(id.value)?.failures ?? 0) + 1;
      this.#retryAt.set(id.value, { at: this.now() + (failures === 1 ? FIRST_RETRY_MS : NEXT_RETRY_MS), failures });
    } finally {
      this.#inFlight.delete(id.value);
    }
  }

  private async accept(id: Id, context: ExecutionContext): Promise<IResult<unknown>> {
    const delivery = await this.deliveries.findById(id);
    if (!delivery) return Result.ok();

    const accepted = delivery.accept();
    if (accepted.isFailure()) return accepted;

    const saved = await this.deliveries.save(delivery);
    if (saved.isFailure()) return saved;

    publishDomainEvents(delivery, context);
    return Result.ok();
  }

  /** One acceptance is written at a time: they share the sender's context. */
  private serially<T>(write: () => Promise<T>): Promise<T> {
    const next = this.#writes.then(write, write);
    this.#writes = next.catch(() => undefined);
    return next;
  }
}
