import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { PassportPhotoReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { ModerationCase } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCase';
import { IModerationCaseRepository } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IModerationCaseRepository';

/** How many times the reaction re-reads the case when another writer saved it first (ADR 53). */
const CONFLICT_ATTEMPTS = 3;

/**
 * The anti-corruption reaction to Accounts' reported passport photo (ADR 145): the report is kept on the case of the photo, under
 * the id Accounts born for it, as a review's is (ADR 66); an upheld one is told back as ReportUpheld, of kind passport-photo.
 * A fact told twice is kept once. A conflict re-reads the case and re-decides, up to three attempts.
 */
export class PassportPhotoReportedIntegrationEventHandler extends EventHandler<PassportPhotoReportedIntegrationEvent> {
  constructor(private readonly cases: IModerationCaseRepository) {
    super();
  }

  async execute(event: PassportPhotoReportedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    const subject = { kind: 'passport-photo' as const, subjectId: p.photoId };
    for (let attempt = 1; ; attempt++) {
      const moderationCase = (await this.cases.findBySubject(subject)) ?? ModerationCase.open(subject);
      if (moderationCase.holds(p.reportId)) return Result.ok();

      const received = moderationCase.receive({
        id: p.reportId,
        reporterId: p.reporterId,
        ownerId: p.accountId,
        reason: p.reason,
        reportedAt: p.reportedAt,
      });
      if (received.isFailure()) return received;

      const saved = await this.cases.save(moderationCase);
      if (saved.isFailure()) {
        if (saved.error.type === 'ConcurrencyConflict' && attempt < CONFLICT_ATTEMPTS) continue;
        return saved;
      }
      publishDomainEvents(moderationCase, context);
      return Result.ok();
    }
  }
}
