import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { PassportPhotoRefused } from '@Contexts/Accounts/Domain/Passport/PassportExceptions';
import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { TravellerPassport } from '@Contexts/Accounts/Domain/Passport/TravellerPassport';
import { PassportPhotoFile } from '@Contexts/Accounts/Domain/Passport/PassportPhotoFile';
import { IPassportPhotoFiles } from '@Contexts/Accounts/Application/Ports/IPassportPhotoFiles';
import { IPassportPhotoNormaliser } from '@Contexts/Accounts/Application/Ports/IPassportPhotoNormaliser';
import { IPassportPhotoSource } from '@Contexts/Accounts/Application/Ports/IPassportPhotoSource';
import { passportPhotoUrl } from '@Contexts/Accounts/Application/Passports';
import {
  PassportPhotoUnreachable,
  PassportPhotoUrlNotAllowed,
} from '@Contexts/Accounts/Application/PassportPhotoExceptions';

import { SetPassportPhotoFromUrlCommandEvent } from './SetPassportPhotoFromUrlCommandEvent';

/**
 * The signed-in traveller sets the photo of their passport from an address: the assistant's way, where the photo is a file the person
 * sent in the conversation or a public image. Akoste fetches what the address holds through the port named for it, with its guards —
 * an address it may not fetch is `PassportPhotoUrlNotAllowed`, one it cannot read in time `PassportPhotoUnreachable`, one too large
 * `PassportPhotoRefused` — and the bytes then take the way the site's bytes take: held to the passport's rules, normalised, kept.
 */
export class SetPassportPhotoFromUrlCommandHandler extends CommandHandler<SetPassportPhotoFromUrlCommandEvent> {
  constructor(
    private readonly passports: IPassportRepository,
    private readonly files: IPassportPhotoFiles,
    private readonly normaliser: IPassportPhotoNormaliser,
    private readonly source: IPassportPhotoSource,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: SetPassportPhotoFromUrlCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const fetched = await this.source.fetch(payload.url);
    if ('refused' in fetched) {
      if (fetched.refused === 'tooLarge') return Result.fail(new PassportPhotoRefused('size'));
      return Result.fail(
        fetched.refused === 'notAllowed'
          ? new PassportPhotoUrlNotAllowed(payload.url, fetched.reason)
          : new PassportPhotoUnreachable(payload.url, fetched.reason),
      );
    }

    const bytes = fetched.bytes;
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
