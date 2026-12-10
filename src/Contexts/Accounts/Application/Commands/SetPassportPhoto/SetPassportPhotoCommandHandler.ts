import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { TravellerPassport } from '@Contexts/Accounts/Domain/Passport/TravellerPassport';
import { PassportPhotoFile } from '@Contexts/Accounts/Domain/Passport/PassportPhotoFile';
import { IPassportPhotoFiles } from '@Contexts/Accounts/Application/Ports/IPassportPhotoFiles';
import { IPassportPhotoNormaliser } from '@Contexts/Accounts/Application/Ports/IPassportPhotoNormaliser';
import { passportPhotoUrl } from '@Contexts/Accounts/Application/Passports';

import { SetPassportPhotoCommandEvent } from './SetPassportPhotoCommandEvent';

/**
 * The signed-in traveller sets the photo of their passport (ADR 145). The file is held to the passport's rules (a JPEG, a PNG or a
 * WebP of at most 5 MB), normalised (upright, at most 480 pixels a side, a JPEG with no metadata) and kept under an id born here,
 * in the command's transaction; the photo it replaces is no longer kept. The answer is the photo: its id and where it is read.
 */
export class SetPassportPhotoCommandHandler extends CommandHandler<SetPassportPhotoCommandEvent> {
  constructor(
    private readonly passports: IPassportRepository,
    private readonly files: IPassportPhotoFiles,
    private readonly normaliser: IPassportPhotoNormaliser,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SetPassportPhotoCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const bytes = new Uint8Array(payload.bytes);
    const file = PassportPhotoFile.from(bytes);
    if (file.isFailure()) return file;
    const normalised = await this.normaliser.normalise({ type: file.data.type, bytes });
    if (normalised.isFailure()) return normalised;

    // A passport is opened by its traveller's first change (ADR 145).
    const passport =
      (await this.passports.findByAccount(by.data.value)) ?? TravellerPassport.openFor(new Id(by.data.value));
    const photoId = Id.generate().value;
    const replaced = passport.setPhoto(photoId, this.clock());

    const saved = await this.passports.save(passport);
    if (saved.isFailure()) return saved;
    await this.files.put(photoId, { type: normalised.data.type, bytes: normalised.data.bytes });
    if (replaced) await this.files.delete([replaced]);

    this.publishDomainEvents(passport, context);
    return Result.ok({ id: photoId, url: passportPhotoUrl(photoId) });
  }
}
