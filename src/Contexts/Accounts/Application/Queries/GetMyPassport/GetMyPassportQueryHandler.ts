import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IPassportQueries } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportQueries';
import { MyPassportView } from '@Contexts/Accounts/Domain/Passport/PassportReadModels';
import { IListingPlaces } from '@Contexts/Accounts/Application/Ports/IListingPlaces';
import { IStayAppreciations } from '@Contexts/Accounts/Application/Ports/IStayAppreciations';
import { ITravellerStays } from '@Contexts/Accounts/Application/Ports/ITravellerStays';
import { passportPhotoUrl, stampsOf, welcomeOf } from '@Contexts/Accounts/Application/Passports';

/**
 * The signed-in traveller reads their own passport, and nobody else's (ADR 145): every element, which of them a host sees, the
 * visas their account earned, the stamps of their completed stays and their preferences. A passport never opened reads empty.
 */
export class GetMyPassportQueryHandler extends QueryHandler<IPassportQueries, void, IResult<MyPassportView>> {
  constructor(
    queries: IPassportQueries,
    private readonly accounts: IAccountQueries,
    private readonly stays: ITravellerStays,
    private readonly places: IListingPlaces,
    private readonly appreciations: IStayAppreciations,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<MyPassportView>> {
    const signedIn = requireSignedIn(context, 'Accounts');
    if (signedIn.isFailure()) return signedIn;
    const accountId = signedIn.data.value;

    const account = await this.accounts.findView(accountId);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));
    const passport = await this.queries.findByAccount(accountId);
    const { stamps, since } = await stampsOf(
      accountId,
      await this.stays.staysOf(accountId),
      { places: this.places, appreciations: this.appreciations },
      dayOf(this.clock()),
    );

    return Result.ok({
      accountId,
      opened: passport !== null,
      firstName: passport?.firstName ?? '',
      lastName: passport?.lastName ?? '',
      presentation: passport?.presentation ?? '',
      languages: passport?.languages ?? [],
      city: passport?.city ?? '',
      photo: passport?.photo ? { id: passport.photo.id, url: passportPhotoUrl(passport.photo.id) } : null,
      shown: passport?.shown ?? [],
      visas: { emailVerified: account.emailVerified, twoFactor: account.twoFactor },
      welcome: await welcomeOf(this.accounts, accountId),
      stamps,
      since,
      preferences: passport?.preferences ?? null,
    });
  }
}
