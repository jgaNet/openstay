import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { PassportPhotoReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { PassportPhotoReportedEvent } from '@Contexts/Accounts/Domain/Passport/PassportEvents';

/**
 * Translates the report of a passport photo into Accounts' published language (ADR 144): Moderation hears of it under the report's
 * id, and decides on it as on a review's. It runs in a transaction of its own, and the integration event is durable with it.
 */
export class PassportPhotoReportedHandler extends EventHandler<PassportPhotoReportedEvent> {
  async execute(event: PassportPhotoReportedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      PassportPhotoReportedIntegrationEvent.set({
        reportId: p.reportId,
        photoId: p.photoId,
        accountId: p.accountId,
        reporterId: p.reporterId,
        reason: p.reason,
        reportedAt: p.reportedAt,
      }),
      context,
    );
    return Result.ok();
  }
}
