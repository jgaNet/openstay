import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { passportOf } from '@Contexts/Accounts/Application/Passports';

import { DescribePassportCommandEvent } from './DescribePassportCommandEvent';

/**
 * The signed-in traveller describes themself on their own passport, and nobody else's (ADR 144): a name, a presentation, the
 * languages they speak and the city they live in. The passport is opened by the first change; it refuses a value it does not take.
 */
export class DescribePassportCommandHandler extends CommandHandler<DescribePassportCommandEvent> {
  constructor(private readonly passports: IPassportRepository) {
    super();
  }

  async execute({ payload }: DescribePassportCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const passport = await passportOf(this.passports, by.data.value);
    const described = passport.describe(payload);
    if (described.isFailure()) return described;

    const saved = await this.passports.save(passport);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(passport, context);
    return Result.ok();
  }
}
