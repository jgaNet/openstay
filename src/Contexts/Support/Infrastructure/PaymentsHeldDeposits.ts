import { IDepositQueries } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositQueries';
import { IHeldDeposits } from '@Contexts/Support/Application/Ports/IHeldDeposits';
import { HeldDeposit } from '@Contexts/Support/Domain/Claim/DTOs';

/**
 * Answers Support's `IHeldDeposits` from Payments' read model (the event-venues storm): Payments owns the deposit and says whether it is
 * held and not yet claimed; Support decides whether a damage may be claimed against it.
 */
export class PaymentsHeldDeposits implements IHeldDeposits {
  constructor(private readonly deposits: IDepositQueries) {}

  async findByBooking(bookingId: string): Promise<HeldDeposit | null> {
    const deposit = await this.deposits.findByBooking(bookingId);
    if (!deposit) return null;
    return {
      amount: deposit.amount,
      held: deposit.status === 'held' && !deposit.claimed,
      releaseOn: deposit.releaseOn,
    };
  }
}
