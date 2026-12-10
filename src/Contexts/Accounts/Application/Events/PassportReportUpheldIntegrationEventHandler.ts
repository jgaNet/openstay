import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ReportUpheldIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { IPassportPhotoFiles } from '@Contexts/Accounts/Application/Ports/IPassportPhotoFiles';

/** How many times the reaction re-reads the passport when another writer saved it first (ADR 53). */
const CONFLICT_ATTEMPTS = 3;

/**
 * The anti-corruption reaction to Moderation's word that a report was upheld (ADR 144): when the upheld thing is a passport photo,
 * the photo is removed from its passport and its bytes deleted. Other kinds are other contexts' to act on. A photo already replaced
 * or removed is left as it is, so a delivery twice removes it once.
 */
export class PassportReportUpheldIntegrationEventHandler extends EventHandler<ReportUpheldIntegrationEvent> {
  constructor(
    private readonly passports: IPassportRepository,
    private readonly files: IPassportPhotoFiles,
  ) {
    super();
  }

  async execute(event: ReportUpheldIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { kind, subjectId } = event.payload;
    if (kind !== 'passport-photo') return Result.ok();

    for (let attempt = 1; ; attempt++) {
      const passport = await this.passports.findByPhoto(subjectId);
      if (!passport || !passport.removeUpheldPhoto(subjectId)) return Result.ok();

      const saved = await this.passports.save(passport);
      if (saved.isFailure()) {
        if (saved.error.type === 'ConcurrencyConflict' && attempt < CONFLICT_ATTEMPTS) continue;
        return saved;
      }
      await this.files.delete([subjectId]);
      publishDomainEvents(passport, context);
      return Result.ok();
    }
  }
}
