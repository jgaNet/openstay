import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { NoPassportPhoto } from '@Contexts/Accounts/Domain/Passport/PassportExceptions';
import { IPassportPhotoFiles } from '@Contexts/Accounts/Application/Ports/IPassportPhotoFiles';

import { RemovePassportPhotoCommandEvent } from './RemovePassportPhotoCommandEvent';

/**
 * The signed-in traveller removes the photo of their passport (ADR 145); a passport with none is refused. Its bytes are deleted in
 * the command's transaction.
 */
export class RemovePassportPhotoCommandHandler extends CommandHandler<RemovePassportPhotoCommandEvent> {
  constructor(
    private readonly passports: IPassportRepository,
    private readonly files: IPassportPhotoFiles,
  ) {
    super();
  }

  async execute(_: RemovePassportPhotoCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const passport = await this.passports.findByAccount(by.data.value);
    if (!passport) return Result.fail(new NoPassportPhoto());
    const removed = passport.removePhoto();
    if (removed.isFailure()) return removed;

    const saved = await this.passports.save(passport);
    if (saved.isFailure()) return saved;
    await this.files.delete([removed.data]);

    this.publishDomainEvents(passport, context);
    return Result.ok();
  }
}
