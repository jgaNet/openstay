import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IPassportQueries } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportQueries';
import { PassportNotShared } from '@Contexts/Accounts/Domain/Passport/PassportExceptions';
import { TravellerPassportView } from '@Contexts/Accounts/Domain/Passport/PassportReadModels';
import { IListingPlaces } from '@Contexts/Accounts/Application/Ports/IListingPlaces';
import { IStayAppreciations } from '@Contexts/Accounts/Application/Ports/IStayAppreciations';
import { ITravellerStays } from '@Contexts/Accounts/Application/Ports/ITravellerStays';
import { PassportReaders, passportPhotoUrl, stampsOf, welcomeOf } from '@Contexts/Accounts/Application/Passports';

/** The name a host reads: the first name and the initial of the last, or null before the traveller gives one. */
function nameOf(firstName: string, lastName: string): string | null {
  if (!firstName) return null;
  const initial = [...lastName][0];
  return initial ? `${firstName} ${initial.toUpperCase()}.` : firstName;
}

/**
 * A host reads the passport of a traveller who asked to stay with them (ADR 145): the name as the first name and an initial, and
 * the visas, always; each other element only when its traveller shows it; never the preferences. Anyone the traveller did not ask
 * is refused (PassportNotShared) — the passport is never public — and an administrator reads it as a host does.
 */
export class GetTravellerPassportQueryHandler extends QueryHandler<
  IPassportQueries,
  { accountId: string },
  IResult<TravellerPassportView>
> {
  constructor(
    queries: IPassportQueries,
    private readonly accounts: IAccountQueries,
    private readonly readers: PassportReaders,
    private readonly stays: ITravellerStays,
    private readonly places: IListingPlaces,
    private readonly appreciations: IStayAppreciations,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(
    { accountId }: { accountId: string },
    context: ExecutionContext,
  ): Promise<IResult<TravellerPassportView>> {
    const signedIn = requireSignedIn(context, 'Accounts');
    if (signedIn.isFailure()) return signedIn;

    if (!(await this.readers.mayRead(signedIn.data.value, accountId))) return Result.fail(new PassportNotShared());
    const account = await this.accounts.findView(accountId);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const passport = await this.queries.findByAccount(accountId);
    const shown = new Set(passport?.shown ?? []);
    const view: TravellerPassportView = {
      accountId,
      name: nameOf(passport?.firstName ?? '', passport?.lastName ?? ''),
      visas: { emailVerified: account.emailVerified, twoFactor: account.twoFactor },
      welcome: await welcomeOf(this.accounts, accountId),
    };
    if (!passport) return Result.ok(view);

    if (shown.has('photo') && passport.photo) {
      view.photo = { id: passport.photo.id, url: passportPhotoUrl(passport.photo.id) };
    }
    if (shown.has('presentation')) view.presentation = passport.presentation;
    if (shown.has('languages')) view.languages = passport.languages;
    if (shown.has('city')) view.city = passport.city;
    if (shown.has('since') || shown.has('stamps')) {
      const { stamps, since } = await stampsOf(
        accountId,
        await this.stays.staysOf(accountId),
        { places: this.places, appreciations: this.appreciations },
        dayOf(this.clock()),
      );
      if (shown.has('since')) view.since = since;
      if (shown.has('stamps')) view.stamps = stamps;
    }
    return Result.ok(view);
  }
}
