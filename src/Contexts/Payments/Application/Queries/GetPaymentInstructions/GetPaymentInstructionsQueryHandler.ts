import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingVerification } from '@Contexts/Payments/Application/Ports/IListingVerification';
import { isRecentChange, PaymentInstructionsView } from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';
import { IBankDetailsQueries } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsQueries';
import { DirectTransferNotOffered } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';

export type GetPaymentInstructionsQuery = { bookingId: string };

/**
 * The traveller of a confirmed booking whose payment is still due reads where to transfer it: the host's bank details as they are now,
 * and the booking's id as the reference of the transfer (ADR 72). `changedRecently` is true when the IBAN took its value less than 7 days
 * before now. In every other case, and to anyone else, the instructions do not exist. Once they exist, they are offered on a listing an
 * administrator verified (ADR 73) and on no other: the booking's listing, as the payment keeps it, is asked of Listings through
 * `IListingVerification` when the traveller asks, and a listing not verified is refused `DirectTransferNotOffered` (feature
 * trusted-direct-transfer).
 */
export class GetPaymentInstructionsQueryHandler extends QueryHandler<
  IBankDetailsQueries,
  GetPaymentInstructionsQuery,
  IResult<PaymentInstructionsView>
> {
  constructor(
    queries: IBankDetailsQueries,
    private readonly listingVerification: IListingVerification,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(
    { bookingId }: GetPaymentInstructionsQuery,
    context: ExecutionContext,
  ): Promise<IResult<PaymentInstructionsView>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.fail(by.error);

    const source = await this.queries.findInstructionsSource(bookingId);
    if (!source || source.travellerId !== by.data.value || !source.payable || !source.details) {
      return Result.fail(new NotFoundException('Payments', 'Payment instructions not found'));
    }

    // A payment that kept no listing is one nobody has checked: not offered either.
    const verified = source.listingId !== null && (await this.listingVerification.isVerified(source.listingId));
    if (!verified) return Result.fail(new DirectTransferNotOffered());

    return Result.ok({
      iban: source.details.iban,
      holder: source.details.holder,
      reference: source.bookingId,
      changedRecently: isRecentChange(source.details.changedAt, this.clock()),
    });
  }
}
