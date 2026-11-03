import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { ITravellerBookings } from '@Contexts/Accounts/Application/Ports/ITravellerBookings';
import { ITravellerFavourites } from '@Contexts/Accounts/Application/Ports/ITravellerFavourites';
import { ITravellerReceipts } from '@Contexts/Accounts/Application/Ports/ITravellerReceipts';
import { TravellerExport } from '@Contexts/Accounts/Application/ReadModel/TravellerExport';

/**
 * A signed-in account asks for everything OpenStay holds about itself, and nothing about anyone else: the caller's id is
 * the only one any port is asked for. The account comes without its password. Its bookings, quotes and holds, its
 * favourites and its receipts are each asked of the context that owns them, through a port this context owns
 * (docs/adr/0050-the-traveller-export.md).
 */
export class ExportMyDataQueryHandler extends QueryHandler<IAccountQueries, void, IResult<TravellerExport>> {
  constructor(
    queries: IAccountQueries,
    private readonly bookings: ITravellerBookings,
    private readonly favourites: ITravellerFavourites,
    private readonly receipts: ITravellerReceipts,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<TravellerExport>> {
    const reader = requireSignedIn(context, 'Accounts');
    if (reader.isFailure()) return Result.fail(reader.error);

    const id = reader.data.value;
    const account = await this.queries.findView(id);
    if (!account) {
      return Result.fail(new NotFoundException('Accounts', 'Account not found', { id }));
    }

    return Result.ok({
      account,
      bookings: await this.bookings.bookingsOf(id),
      quotes: await this.bookings.quotesOf(id),
      holds: await this.bookings.holdsOf(id),
      favourites: await this.favourites.listFor(id),
      receipts: await this.receipts.ofTraveller(id),
    });
  }
}
