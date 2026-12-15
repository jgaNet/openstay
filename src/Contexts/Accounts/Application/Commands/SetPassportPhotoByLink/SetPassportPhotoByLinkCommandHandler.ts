import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { PassportPhotoUploadLinkNotFound } from '@Contexts/Accounts/Domain/Passport/PassportExceptions';
import { PassportPhotoFile } from '@Contexts/Accounts/Domain/Passport/PassportPhotoFile';
import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { IPassportPhotoFiles } from '@Contexts/Accounts/Application/Ports/IPassportPhotoFiles';
import { IPassportPhotoNormaliser } from '@Contexts/Accounts/Application/Ports/IPassportPhotoNormaliser';
import { passportPhotoUrl } from '@Contexts/Accounts/Application/Passports';

import { SetPassportPhotoByLinkCommandEvent } from './SetPassportPhotoByLinkCommandEvent';

/**
 * Whoever holds the upload link of a passport's photo sets it from their device, without signing in: the link is the proof. The
 * file is checked first, the link next (one no passport ever opened is `PassportPhotoUploadLinkNotFound`; the passport refuses one
 * used, replaced or expired), then the photo is normalised and kept as the traveller's own would be, and the link is closed by it.
 * The answer is the photo: its id and where it is read.
 */
export class SetPassportPhotoByLinkCommandHandler extends CommandHandler<SetPassportPhotoByLinkCommandEvent> {
  /** The link carries its own proof: nobody signs in to send through it (API-CALLER-AT-TRANSPORT). */
  static readonly anonymous = true;

  constructor(
    private readonly passports: IPassportRepository,
    private readonly files: IPassportPhotoFiles,
    private readonly normaliser: IPassportPhotoNormaliser,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SetPassportPhotoByLinkCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const bytes = new Uint8Array(payload.bytes);
    const file = PassportPhotoFile.from(bytes);
    if (file.isFailure()) return file;

    const passport = await this.passports.findByPhotoUploadLink(payload.secret);
    if (!passport) return Result.fail(new PassportPhotoUploadLinkNotFound());
    const now = this.clock();
    const open = passport.photoUploadLinkOpen(payload.secret, now);
    if (open.isFailure()) return open;

    const normalised = await this.normaliser.normalise({ type: file.data.type, bytes });
    if (normalised.isFailure()) return normalised;

    const photoId = Id.generate().value;
    const replaced = passport.setPhotoByLink(payload.secret, photoId, now);
    if (replaced.isFailure()) return replaced;

    const saved = await this.passports.save(passport);
    if (saved.isFailure()) return saved;
    await this.files.put(photoId, { type: normalised.data.type, bytes: normalised.data.bytes });
    if (replaced.data) await this.files.delete([replaced.data]);

    this.publishDomainEvents(passport, context);
    return Result.ok({ id: photoId, url: passportPhotoUrl(photoId) });
  }
}
