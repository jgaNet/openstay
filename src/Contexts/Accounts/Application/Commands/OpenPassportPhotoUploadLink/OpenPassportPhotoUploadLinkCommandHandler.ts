import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { TravellerPassport } from '@Contexts/Accounts/Domain/Passport/TravellerPassport';
import { IPassportPhotoUploadSecrets } from '@Contexts/Accounts/Application/Ports/IPassportPhotoUploadSecrets';

import { OpenPassportPhotoUploadLinkCommandEvent } from './OpenPassportPhotoUploadLinkCommandEvent';

/**
 * The signed-in traveller opens an upload link for the photo of their passport, as a host does for a listing's photos (ADR 130):
 * whoever holds it sets the photo from their device without signing in, once, within thirty minutes. A link already open is closed
 * by it. The answer is the page the link opens and when it expires: the assistant hands it to the traveller.
 */
export class OpenPassportPhotoUploadLinkCommandHandler extends CommandHandler<OpenPassportPhotoUploadLinkCommandEvent> {
  constructor(
    private readonly passports: IPassportRepository,
    private readonly secrets: IPassportPhotoUploadSecrets,
    private readonly uploadPage: (secret: string) => string,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_: OpenPassportPhotoUploadLinkCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    // A passport is opened by its traveller's first change (ADR 145).
    const passport =
      (await this.passports.findByAccount(by.data.value)) ?? TravellerPassport.openFor(new Id(by.data.value));
    const opened = passport.openPhotoUploadLink(this.secrets.generate(), this.clock());
    if (opened.isFailure()) return opened;

    const saved = await this.passports.save(passport);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(passport, context);
    return Result.ok({ url: this.uploadPage(opened.data.secret), expiresAt: opened.data.expiresAt.toISOString() });
  }
}
