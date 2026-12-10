import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPassportQueries } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportQueries';
import { PassportNotShared } from '@Contexts/Accounts/Domain/Passport/PassportExceptions';
import { PassportPhotoBytesView } from '@Contexts/Accounts/Domain/Passport/PassportReadModels';
import { PassportReaders } from '@Contexts/Accounts/Application/Passports';

/**
 * The bytes of a passport photo, read by whom the passport shows it to (ADR 144): its traveller; a host they asked, when they show
 * the photo; an administrator, who moderates it. A photo replaced or removed is no longer read. Anyone else is refused as for the
 * passport: the photo has no public address.
 */
export class GetPassportPhotoQueryHandler extends QueryHandler<
  IPassportQueries,
  { photoId: string },
  IResult<PassportPhotoBytesView>
> {
  constructor(
    queries: IPassportQueries,
    private readonly readers: PassportReaders,
  ) {
    super(queries);
  }

  async execute({ photoId }: { photoId: string }, context: ExecutionContext): Promise<IResult<PassportPhotoBytesView>> {
    const signedIn = requireSignedIn(context, 'Accounts');
    if (signedIn.isFailure()) return signedIn;
    const readerId = signedIn.data.value;

    const notFound = () => Result.fail(new NotFoundException('Accounts', 'Photo not found'));
    const passport = await this.queries.findByPhoto(photoId);
    if (!passport) return notFound();
    if (!(await this.readers.mayRead(readerId, passport.accountId))) return Result.fail(new PassportNotShared());
    const host = readerId !== passport.accountId && !(await this.readers.isAdministrator(readerId));
    if (host && !passport.shown.includes('photo')) return Result.fail(new PassportNotShared());

    const bytes = await this.queries.findPhoto(photoId);
    return bytes ? Result.ok(bytes) : notFound();
  }
}
