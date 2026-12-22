import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ProviderRequestReleasedEvent } from '@Contexts/Payments/Domain/ProviderRequest/ProviderRequestEvents';

/**
 * The policy on a request to the provider released by an administrator (ADR 206): money may move again under its key, so the decision
 * is said to the audit log as AdministratorDecided, about the request's key, published through the outbox with the release.
 */
export class ProviderRequestReleasedHandler extends EventHandler<ProviderRequestReleasedEvent> {
  async execute(event: ProviderRequestReleasedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'provider-request-released',
        subjectId: p.key,
        adminId: p.adminId,
        note: 'seen at the provider to have done nothing; may be sent again under its key',
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
