import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import {
  PassportPhotoUploadLinkExpired,
  PassportPhotoUploadLinkNotFound,
} from '@Contexts/Accounts/Domain/Passport/PassportExceptions';
import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';

/** What the upload page shows before the traveller picks their photo: whether the link takes one, until when, and if one is set. */
export interface PassportPhotoUploadLinkView {
  status: 'open' | 'closed' | 'expired';
  expiresAt: string | null;
  hasPhoto: boolean;
}

/**
 * The upload link of a passport's photo as its page reads it, for whoever holds it: whether it is open, closed (used or replaced) or
 * expired, and whether the passport has a photo the new one will replace. Nothing else of the passport: the link is no way to read
 * it. A link no passport ever opened is `PassportPhotoUploadLinkNotFound`.
 */
export class GetPassportPhotoUploadLinkQueryHandler extends QueryHandler<
  IPassportRepository,
  { secret: string },
  IResult<PassportPhotoUploadLinkView>
> {
  constructor(
    passports: IPassportRepository,
    private readonly clock: Clock,
  ) {
    super(passports);
  }

  async execute(
    { secret }: { secret: string },
    _context: ExecutionContext,
  ): Promise<IResult<PassportPhotoUploadLinkView>> {
    const passport = await this.queries.findByPhotoUploadLink(secret);
    if (!passport) return Result.fail(new PassportPhotoUploadLinkNotFound());

    const open = passport.photoUploadLinkOpen(secret, this.clock());
    const status = open.isSuccess()
      ? 'open'
      : open.error instanceof PassportPhotoUploadLinkExpired
        ? 'expired'
        : 'closed';
    return Result.ok({
      status,
      expiresAt: open.isSuccess() ? open.data.expiresAt.toISOString() : null,
      hasPhoto: passport.photoId !== null,
    });
  }
}
