import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import {
  InvalidRefundAmount,
  PaymentNotPaid,
  RefundExceedsPaid,
} from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { RefundPreviewView } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';
import { digestOfRefund } from '@Contexts/Payments/Domain/Payment/RefundDigest';

export type GetRefundPreviewQuery = { bookingId: string; amount: unknown };

/**
 * The intention of a refund, prepared for the host or a manager of the listing's organisation before they ask the person's
 * approval (ADR 100): for a booking and an amount, what is still refundable of its payment now, what would remain after, and the
 * digest that binds an approval to the two. It refuses what the refund would refuse, under the same names: a payment not paid, an
 * amount that is not a whole number of cents or less than one, an amount above what is refundable; and anyone the refund would
 * refuse, as the refund does.
 */
export class GetRefundPreviewQueryHandler extends QueryHandler<
  IPaymentQueries,
  GetRefundPreviewQuery,
  IResult<RefundPreviewView>
> {
  constructor(
    queries: IPaymentQueries,
    private readonly listingActors: IListingActors,
  ) {
    super(queries);
  }

  async execute(
    { bookingId, amount: raw }: GetRefundPreviewQuery,
    context: ExecutionContext,
  ): Promise<IResult<RefundPreviewView>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.fail(by.error);

    const payment = await this.queries.findRefundableByBooking(bookingId);
    if (!payment) return Result.fail(new PaymentNotPaid());

    const may =
      payment.listingId !== null && (await this.listingActors.managesListing(payment.listingId, by.data.value));
    if (!may) {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the listing, or a manager of its organisation, refunds a booking',
        ),
      );
    }
    if (payment.status !== 'paid') return Result.fail(new PaymentNotPaid());

    const amount = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1) {
      return Result.fail(new InvalidRefundAmount(raw));
    }
    if (amount > payment.refundable) return Result.fail(new RefundExceedsPaid(payment.refundable));

    return Result.ok({
      bookingId,
      amount,
      currency: payment.currency,
      refundable: payment.refundable,
      remainingAfter: payment.refundable - amount,
      digest: digestOfRefund({ bookingId, amount, currency: payment.currency, refundable: payment.refundable }),
    });
  }
}
