import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { TransferProofFileView } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

export type GetTransferProofQuery = { bookingId: string };

/**
 * The proof of transfer of a booking, byte for byte, with its type (feature 73). The traveller downloads it, and whoever reads the
 * booking as its host side: the listing's host and the members of its organisation. To anyone else, and while there is none, it does
 * not exist.
 */
export class GetTransferProofQueryHandler extends QueryHandler<
  IPaymentQueries,
  GetTransferProofQuery,
  IResult<TransferProofFileView>
> {
  constructor(
    queries: IPaymentQueries,
    private readonly listingActors: IListingActors,
  ) {
    super(queries);
  }

  async execute(
    { bookingId }: GetTransferProofQuery,
    context: ExecutionContext,
  ): Promise<IResult<TransferProofFileView>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.fail(by.error);

    const proof = await this.queries.findTransferProofFile(bookingId);
    if (!proof) return Result.fail(new NotFoundException('Payments', 'Proof of transfer not found'));

    const reads =
      proof.travellerId === by.data.value ||
      (proof.listingId !== null && (await this.listingActors.seesListing(proof.listingId, by.data.value)));
    if (!reads) return Result.fail(new NotFoundException('Payments', 'Proof of transfer not found'));

    return Result.ok(proof);
  }
}
