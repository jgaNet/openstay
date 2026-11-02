import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IStatementLedger } from '@Contexts/Payments/Application/Ports/IStatementLedger';
import { DisputeClosedEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

/**
 * A dispute the traveller's bank lost is on its host's statement, as the disputed amount leaving it, at the moment the provider gave
 * (docs/adr/0041-disputes.md). A dispute won is no line: the payout was never touched by it.
 */
export class DisputeStatementHandler extends EventHandler<DisputeClosedEvent> {
  constructor(private readonly ledger: IStatementLedger) {
    super();
  }

  async execute(event: DisputeClosedEvent): Promise<IResult<unknown>> {
    const { disputeId, bookingId, hostId, disputeAmount, outcome, at } = event.payload;
    if (outcome !== 'lost') return Result.ok();

    await this.ledger.record({
      id: `dispute:${disputeId}`,
      hostId,
      bookingId,
      type: 'dispute',
      amount: -disputeAmount,
      at,
    });
    return Result.ok();
  }
}
