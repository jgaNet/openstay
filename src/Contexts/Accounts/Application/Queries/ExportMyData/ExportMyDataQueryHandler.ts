import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { AccountView } from '@Contexts/Accounts/Domain/Account/AccountReadModels';
import {
  ExportedBooking,
  ExportedHold,
  ExportedQuote,
  ITravellerBookings,
} from '@Contexts/Accounts/Application/Ports/ITravellerBookings';
import { ExportedFavourite, ITravellerFavourites } from '@Contexts/Accounts/Application/Ports/ITravellerFavourites';
import { ExportedReceipt, ITravellerReceipts } from '@Contexts/Accounts/Application/Ports/ITravellerReceipts';

/** Everything OpenStay holds about a traveller (ADR 51). The account has no password: its read model never has one. */
export interface TravellerExport {
  account: AccountView;
  bookings: ExportedBooking[];
  quotes: ExportedQuote[];
  holds: ExportedHold[];
  favourites: ExportedFavourite[];
  receipts: ExportedReceipt[];
}

/** `at` is the moment the running holds are read at; it defaults to the clock's now. */
export type ExportMyDataQuery = { at?: Date };

/** A signed-in account exports its own data, and nobody else's: every port is asked for the caller alone. */
export class ExportMyDataQueryHandler extends QueryHandler<
  IAccountQueries,
  ExportMyDataQuery,
  IResult<TravellerExport>
> {
  constructor(
    queries: IAccountQueries,
    private readonly bookings: ITravellerBookings,
    private readonly favourites: ITravellerFavourites,
    private readonly receipts: ITravellerReceipts,
    private readonly clock: () => Date,
  ) {
    super(queries);
  }

  async execute(
    { at = this.clock() }: ExportMyDataQuery,
    context: ExecutionContext,
  ): Promise<IResult<TravellerExport>> {
    const signedIn = requireSignedIn(context, 'Accounts');
    if (signedIn.isFailure()) return signedIn;
    const id = signedIn.data.value;

    const account = await this.queries.findView(id);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const [bookings, quotes, holds, favourites, receipts] = await Promise.all([
      this.bookings.bookingsOf(id),
      this.bookings.quotesOf(id),
      this.bookings.holdsOf(id, at),
      this.favourites.favouritesOf(id),
      this.receipts.receiptsOf(id),
    ]);
    return Result.ok({ account, bookings, quotes, holds, favourites, receipts });
  }
}
