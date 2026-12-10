import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { passportOf } from '@Contexts/Accounts/Application/Passports';

import { SetPassportVisibilityCommandEvent } from './SetPassportVisibilityCommandEvent';

/**
 * The signed-in traveller chooses which elements of their passport a host sees (ADR 144), each hidden until shown. An element the
 * passport does not have is refused by name; a choice that changes nothing saves and records nothing.
 */
export class SetPassportVisibilityCommandHandler extends CommandHandler<SetPassportVisibilityCommandEvent> {
  constructor(private readonly passports: IPassportRepository) {
    super();
  }

  async execute({ payload }: SetPassportVisibilityCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const passport = await passportOf(this.passports, by.data.value);
    const set = passport.setVisibility(payload.shown);
    if (set.isFailure()) return set;
    if (!set.data && passport.version > 0) return Result.ok();

    const saved = await this.passports.save(passport);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(passport, context);
    return Result.ok();
  }
}
