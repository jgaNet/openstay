import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ClaimRefundDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/SupportIntegrationEvents';

import { HostDebt } from '@Contexts/Payments/Domain/HostDebt/HostDebt';
import { IHostDebtRepository } from '@Contexts/Payments/Domain/HostDebt/Ports/IHostDebtRepository';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';

/**
 * The anti-corruption reaction to Support's decision of a claim for the traveller with an amount (request 72, ADR 75): the refund the
 * decision carries is owed by the booking's payment, as a host's refund is (ADR 36). The payment caps it at what is still refundable, and
 * owes nothing when it is not paid through the provider. A claim already refunded is nothing new, so a decision heard twice refunds once.
 * It runs in a transaction of its own.
 *
 * A claim decided once the booking's payout was opened (a claim opened after the arrival was settled, up to 14 days after the check-out)
 * is refunded all the same, from Akoste's balance: the host owes it back, up to what the payout paid for the booking, and it is deducted
 * from their next payouts (ADR 161). The payout is read in this transaction, so a payout opened after the refund, which already pays the
 * booking less it, owes nothing.
 */
export class ClaimRefundDecidedIntegrationEventHandler extends EventHandler<ClaimRefundDecidedIntegrationEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly payouts: IPayoutRepository,
    private readonly debts: IHostDebtRepository,
  ) {
    super();
  }

  async execute(event: ClaimRefundDecidedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    const payment = await this.payments.findByBooking(p.bookingId);
    if (!payment) return Result.ok();
    if (payment.refunds.some(refund => refund.claimId === p.claimId)) return Result.ok();

    const owed = payment.refundForClaim(
      { claimId: p.claimId, amount: p.amount, note: p.note, by: p.by },
      new Date(p.at),
    );
    if (owed.isFailure()) return owed;
    if (owed.data === null) return Result.ok();

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    publishDomainEvents(payment, context);

    const payout = await this.payouts.findLiveByBooking(p.bookingId);
    if (!payout) return Result.ok();
    const debt =
      (await this.debts.findByHost(payout.hostId, payout.currency)) ??
      HostDebt.open({ hostId: payout.hostId, currency: payout.currency });
    const paidOut = payout.bookings.find(booking => booking.bookingId === p.bookingId)?.amount ?? 0;
    const incurred = debt.incur(
      { refundId: owed.data.id, bookingId: p.bookingId, payoutId: payout.id, refunded: owed.data.amount, paidOut },
      new Date(p.at),
    );
    if (incurred.isFailure()) return incurred;
    if (incurred.data === 0) return Result.ok();

    const kept = await this.debts.save(debt);
    if (kept.isFailure()) return kept;
    publishDomainEvents(debt, context);
    return Result.ok();
  }
}
