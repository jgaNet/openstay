import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { IDeliveries } from '@Contexts/Notifications/Application/Ports/IDeliveries';
import { INoticeService } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { Delivery } from '@Contexts/Notifications/Domain/Delivery/Delivery';

/**
 * The sender of the notices owed (ADR 11). The composition root runs it on a timer while a notification service is configured:
 * no caller asks for it, so it is no command.
 *
 * Each due notice is sent once per run, outside any transaction: a call to the service may take two seconds, and must not hold the
 * database meanwhile. Its answer is then recorded in a transaction of its own, over the version the notice was read at. If the
 * process dies after the service accepted a notice and before the answer is recorded, the notice is still owed on the next run and
 * is sent again with the same id, which the service recognises as the same notice.
 */
export class SendOwedNoticesSweep {
  constructor(
    private deliveries: IDeliveries,
    private service: INoticeService,
  ) {}

  /** Sends every notice due at `at` once; answers how many the service accepted in this run. */
  async run(context: ExecutionContext, at: string = new Date().toISOString()): Promise<number> {
    const due = await this.deliveries.findDueBefore(at);

    let accepted = 0;
    for (const delivery of due) {
      const sent = await this.service.send(delivery.notice);
      const result = await context.withTransaction(() => this.record(delivery, sent, at, context));
      if (result.isFailure()) {
        context.logger?.warn(`The notice ${delivery.notice.id} was not recorded: ${result.error.message}`, {
          traceId: context.traceId,
        });
      } else if (result.data) {
        accepted++;
      }
    }
    return accepted;
  }

  /** Records the attempt's answer, and answers whether the service accepted the notice. */
  private async record(
    delivery: Delivery,
    accepted: boolean,
    at: string,
    context: ExecutionContext,
  ): Promise<IResult<boolean>> {
    const recorded = accepted ? delivery.attemptAccepted(at) : delivery.attemptFailed(at);
    if (recorded.isFailure()) return Result.fail(recorded.error);

    const saved = await this.deliveries.save(delivery);
    if (saved.isFailure()) return Result.fail(saved.error);

    if (accepted) publishDomainEvents(delivery, context);
    return Result.ok(accepted);
  }
}
