import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { StayInvoiceView } from '@Contexts/Payments/Domain/Invoice/InvoiceReadModels';
import { IInvoiceQueries } from '@Contexts/Payments/Domain/Invoice/Ports/IInvoiceQueries';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

export type GetInvoiceQuery = { bookingId: string };

/**
 * The invoice of a stay with its credit notes, for the traveller who asked for it, the host who issued it and the members of the
 * listing's organisation (traveller invoices). A stay whose invoice nobody asked for yet, and any other caller, read as not found.
 */
export class GetInvoiceQueryHandler extends QueryHandler<IInvoiceQueries, GetInvoiceQuery, IResult<StayInvoiceView>> {
  constructor(
    queries: IInvoiceQueries,
    private readonly payments: IPaymentQueries,
    private readonly listingActors: IListingActors,
  ) {
    super(queries);
  }

  async execute({ bookingId }: GetInvoiceQuery, context: ExecutionContext): Promise<IResult<StayInvoiceView>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.fail(by.error);

    const found = await this.queries.findByBooking(bookingId);
    const notFound: IResult<StayInvoiceView> = Result.fail(
      new NotFoundException('Payments', 'No invoice for this stay'),
    );
    if (!found) return notFound;
    const { hostId, travellerId, ...view } = found;
    if (by.data.value === travellerId || by.data.value === hostId) return Result.ok(view);

    const parties = await this.payments.findRefundsByBooking(bookingId);
    const sees =
      parties !== null &&
      parties.listingId !== null &&
      (await this.listingActors.seesListing(parties.listingId, by.data.value));
    return sees ? Result.ok(view) : notFound;
  }
}
