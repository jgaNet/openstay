import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { AccountClosedEvent } from '@Contexts/Accounts/Domain/Account/AccountClosed';
import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { IPassportPhotoFiles } from '@Contexts/Accounts/Application/Ports/IPassportPhotoFiles';

/** How many times the reaction re-reads the passport when another writer saved it first (ADR 53). */
const CONFLICT_ATTEMPTS = 3;

/**
 * The account closed, and its passport goes with it (ADR 52, ADR 145): every text, the photo and its bytes, the choices and the
 * preferences. An account with no passport has nothing to erase. A fact told twice erases once more, which changes nothing.
 */
export class ErasePassportOnAccountClosedHandler extends EventHandler<AccountClosedEvent> {
  constructor(
    private readonly passports: IPassportRepository,
    private readonly files: IPassportPhotoFiles,
  ) {
    super();
  }

  async execute(event: AccountClosedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    for (let attempt = 1; ; attempt++) {
      const passport = await this.passports.findByAccount(event.payload.accountId);
      if (!passport) return Result.ok();

      const photoId = passport.erase();
      const saved = await this.passports.save(passport);
      if (saved.isFailure()) {
        if (saved.error.type === 'ConcurrencyConflict' && attempt < CONFLICT_ATTEMPTS) continue;
        return saved;
      }
      if (photoId) await this.files.delete([photoId]);
      publishDomainEvents(passport, context);
      return Result.ok();
    }
  }
}
