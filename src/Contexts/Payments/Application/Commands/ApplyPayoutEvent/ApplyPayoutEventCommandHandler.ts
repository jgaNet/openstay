import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyPayoutEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPayoutEvent/ApplyPayoutEventCommandEvent';
import { payoutEntries, providerTime } from '@Contexts/Payments/Application/Ledger/LedgerEntries';
import { ILedger } from '@Contexts/Payments/Application/Ports/ILedger';
import { IPayouts } from '@Contexts/Payments/Application/Ports/IPayouts';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';

/**
 * The provider's word about a payout, believed and applied once (ADR 37, ADR 38). A payout.paid marks the payout OpenStay made as paid; a
 * payout.failed marks it failed, which lets the sweep request a new payout for the booking. A payout OpenStay did not make is ignored and
 * answered as handled. Each event's id is kept in the transaction that applies it. The payout that becomes paid writes its line to the
 * ledger in the same transaction; one that fails writes none (feature 35).
 */
export class ApplyPayoutEventCommandHandler extends CommandHandler<ApplyPayoutEventCommandEvent> {
  constructor(
    private payouts: IPayouts,
    private events: IProviderEvents,
    private ledger: ILedger,
  ) {
    super();
  }

  async execute({ payload }: ApplyPayoutEventCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (await this.events.recorded(payload.id)) return Result.ok();

    const providerPayoutId = typeof payload.data?.id === 'string' ? payload.data.id : '';
    const payout = providerPayoutId === '' ? null : await this.payouts.findByProviderPayout(providerPayoutId);
    if (payout) {
      const before = payout.status;
      const applied =
        payload.type === 'payout.failed'
          ? payout.failed({ providerPayoutId })
          : payload.type === 'payout.paid'
            ? payout.paid({ providerPayoutId })
            : Result.ok();
      if (applied.isFailure()) return applied;
      if (payout.status !== before) {
        const saved = await this.payouts.save(payout);
        if (saved.isFailure()) return saved;
        this.publishDomainEvents(payout, context);
        if (before === 'pending' && payout.status === 'paid') {
          await this.ledger.record(payoutEntries(payout, providerTime(payload.created), payload.id));
        }
      }
    }

    return this.events.record(payload.id, payload.type);
  }
}
