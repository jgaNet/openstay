import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { IStatementLedger } from '@Contexts/Payments/Application/Ports/IStatementLedger';
import { payoutEntries, providerMoment } from '@Contexts/Payments/Application/Statement/StatementEntries';
import { IHostDebtRepository } from '@Contexts/Payments/Domain/HostDebt/Ports/IHostDebtRepository';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';

import { ApplyPayoutEventEventCommandEvent } from './ApplyPayoutEventEventCommandEvent';

/** The provider's webhooks about a payout, the only ones this command applies (ADR 37). */
const PAYOUT_EVENTS = ['payout.paid', 'payout.failed'];

/**
 * Applies a payout webhook, once (ADR 37, ADR 38). `payout.paid` makes the pending payout paid: the host has the money. `payout.failed`
 * makes it failed, which is final; the next run opens a new payout for the booking, under its next key, and asks the provider for it.
 * A payout Akoste does not know is nothing to move. A payout the provider says paid is taken down in the host's ledger at the
 * moment the provider gave (ADR 39). A payout that failed gives back to what the host owes Akoste what it deducted, and no longer counts
 * what refunds made after it was opened made the host owe, in the same transaction (ADR 161).
 * The event is recorded in the transaction that applies it, as every webhook is (ADR 29), so that the provider's sending it again
 * changes nothing.
 */
export class ApplyPayoutEventEventCommandHandler extends CommandHandler<ApplyPayoutEventEventCommandEvent> {
  /** The provider's webhook reaches it, and nobody signs in there; the signature is checked first (docs/adr/0053). */
  static readonly anonymous = true;

  constructor(
    private readonly payouts: IPayoutRepository,
    private readonly events: IProviderEvents,
    private readonly ledger: IStatementLedger,
    private readonly clock: Clock,
    private readonly debts: IHostDebtRepository,
  ) {
    super();
  }

  async execute({ payload }: ApplyPayoutEventEventCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (!PAYOUT_EVENTS.includes(payload.type)) return Result.ok();
    if (await this.events.has(payload.id)) return Result.ok();

    const { id, amount, currency } = payload.data;
    if (typeof id === 'string') {
      const payout = await this.payouts.findByProviderPayoutId(id);
      if (payout) {
        const before = payout.status;
        const moment = providerMoment(payload.created, this.clock());
        if (payload.type === 'payout.failed') {
          payout.receiveFailed();
        } else {
          const paid = payout.receivePaid({ amount, currency }, moment);
          if (paid.isFailure()) return paid;
        }
        const saved = await this.payouts.save(payout);
        if (saved.isFailure()) return saved;
        this.publishDomainEvents(payout, context);
        if (before === 'pending' && payout.status === 'paid') {
          await this.ledger.record(payoutEntries(payout, moment.toISOString()));
        }
        if (before === 'pending' && payout.status === 'failed') {
          const debt = await this.debts.findByHost(payout.hostId, payout.currency);
          if (debt) {
            debt.payoutFailed(payout.id, this.clock());
            const kept = await this.debts.save(debt);
            if (kept.isFailure()) return kept;
            this.publishDomainEvents(debt, context);
          }
        }
      }
    }

    await this.events.record(payload.id);
    return Result.ok();
  }
}
