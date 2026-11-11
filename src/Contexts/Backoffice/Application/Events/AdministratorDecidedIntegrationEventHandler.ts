import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { AuditEntry } from '@Contexts/Backoffice/Domain/AuditEntry/AuditEntry';
import { IAuditEntryRepository } from '@Contexts/Backoffice/Domain/AuditEntry/Ports/IAuditEntryRepository';

/**
 * The reaction to an administrator's decision, from whichever context took it (Moderation, Accounts, Listings): one announcement is one
 * decision, and one decision is one entry (ADR 70). The base handler runs it in its own transaction and keeps the message once, so a
 * fact delivered twice is written once.
 */
export class AdministratorDecidedIntegrationEventHandler extends EventHandler<AdministratorDecidedIntegrationEvent> {
  constructor(private readonly entries: IAuditEntryRepository) {
    super();
  }

  async execute(event: AdministratorDecidedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    const written = AuditEntry.create({
      adminId: p.adminId,
      action: p.action,
      subjectId: p.subjectId,
      note: p.note,
      at: p.at,
    });
    if (written.isFailure()) return written;

    const saved = await this.entries.save(written.data);
    if (saved.isFailure()) return saved;
    publishDomainEvents(written.data, context);
    return Result.ok();
  }
}
