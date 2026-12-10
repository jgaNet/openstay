import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { NoPassportPhoto, PassportNotShared } from '@Contexts/Accounts/Domain/Passport/PassportExceptions';
import { PassportReaders } from '@Contexts/Accounts/Application/Passports';

import { ReportPassportPhotoCommandEvent } from './ReportPassportPhotoCommandEvent';

/**
 * A signed-in account reports the photo of a traveller's passport (ADR 144). Only someone it is shown to may: a host the traveller
 * asked to stay with, when the traveller shows the photo; anyone else is refused as for reading it. The passport refuses its own
 * traveller, a second report by one account and a reason that is empty or too long; the report's id is born there, and Moderation
 * hears of it in Accounts' published language.
 */
export class ReportPassportPhotoCommandHandler extends CommandHandler<ReportPassportPhotoCommandEvent> {
  constructor(
    private readonly passports: IPassportRepository,
    private readonly readers: PassportReaders,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ReportPassportPhotoCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const reporterId = by.data.value;

    if (!(await this.readers.mayRead(reporterId, payload.accountId))) return Result.fail(new PassportNotShared());
    const passport = await this.passports.findByAccount(payload.accountId);
    if (!passport || (reporterId !== payload.accountId && !passport.shows('photo'))) {
      return Result.fail(new NoPassportPhoto());
    }

    const reported = passport.reportPhoto({ reporterId, reason: payload.reason, at: this.clock() });
    if (reported.isFailure()) return reported;

    const saved = await this.passports.save(passport);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(passport, context);
    return Result.ok({ id: reported.data });
  }
}
