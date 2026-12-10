import { ITravellerCards } from '@Contexts/Booking/Application/Ports/ITravellerCards';
import { ICardCheckQueries } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckQueries';

/**
 * Answers Booking's TravellerCards port from Payments' read model: a traveller has a verified card when Payments says their card check
 * is verified. Payments owns the check; this is the only place its read model is read for it here (the free-hosting storm).
 */
export class PaymentsTravellerCards implements ITravellerCards {
  constructor(private readonly checks: ICardCheckQueries) {}

  async hasVerifiedCard(accountId: string): Promise<boolean> {
    const check = await this.checks.findByAccount(accountId);
    return check?.status === 'verified';
  }
}
