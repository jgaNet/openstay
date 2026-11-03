import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { ITravellerBookings } from '@Contexts/Accounts/Application/Ports/ITravellerBookings';
import { ITravellerFavourites } from '@Contexts/Accounts/Application/Ports/ITravellerFavourites';
import { ITravellerReceipts } from '@Contexts/Accounts/Application/Ports/ITravellerReceipts';
import { TravellerExport } from '@Contexts/Accounts/Application/ReadModel/TravellerExport';

/**
 * The signed-in person's own data, all of it, in one answer (feature 49): their account, without its password, their bookings with
 * their history and conditions, their quotes, their holds, their favourites and their receipts. Accounts assembles it through the ports
 * it owns over Booking, Listings and Payments, and reads nobody else's: the caller's id is the only one this reads.
 */
export class ExportMyDataQueryHandler extends QueryHandler<IAccountQueries, undefined, IResult<TravellerExport>> {
  constructor(
    accounts: IAccountQueries,
    private bookings: ITravellerBookings,
    private favourites: ITravellerFavourites,
    private receipts: ITravellerReceipts,
  ) {
    super(accounts);
  }

  async execute(_: undefined, context: ExecutionContext): Promise<IResult<TravellerExport>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const account = await this.queries.findById(who);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const at = new Date().toISOString();
    return Result.ok({
      account,
      bookings: await this.bookings.bookingsOf(who, at),
      quotes: await this.bookings.quotesOf(who),
      holds: await this.bookings.holdsOf(who, at),
      favourites: await this.favourites.favouritesOf(who),
      receipts: await this.receipts.receiptsOf(who),
    });
  }
}
