import { DomainEvent } from '@Architecture/Domain';

/** What every fact of a deposit says: whose booking it is, the two sides, and the amount, in the minor unit of its currency. */
interface DepositFact {
  depositId: string;
  bookingId: string;
  travellerId: string;
  hostId: string;
  amount: number;
  currency: string;
}

/**
 * An event venue's booking was accepted with a deposit: Payments will hold it on the traveller's card the day before the event, `holdOn`,
 * YYYY-MM-DD (the event-venues storm).
 */
export class DepositRequestedEvent extends DomainEvent<DepositFact & { holdOn: string }> {}

/** The provider holds the deposit on the traveller's card, charging nothing, until `releaseOn`, YYYY-MM-DD (the event-venues storm). */
export class DepositHeldEvent extends DomainEvent<DepositFact & { at: string; releaseOn: string }> {}

/**
 * The provider could not hold the deposit on the traveller's card, with its `reason`: the traveller and the host are told; the traveller
 * may have another card verified and ask again, the host may cancel or keep the event without a deposit (the event-venues storm).
 */
export class DepositHoldFailedEvent extends DomainEvent<
  DepositFact & { reason: string; attempt: number; at: string }
> {}

/** The deposit was let go of: nothing was taken from the card, or what was left of it once a damage was decided (the event-venues storm). */
export class DepositReleasedEvent extends DomainEvent<DepositFact & { at: string }> {}

/** The host keeps the event without the deposit the provider could not hold (the event-venues storm). */
export class DepositWaivedEvent extends DomainEvent<DepositFact & { by: string; at: string }> {}

/** The host declared a damage against the deposit held: it is not released until an administrator decides (the event-venues storm). */
export class DepositClaimedEvent extends DomainEvent<DepositFact & { claimId: string }> {}

/** An administrator decided the damage: `captured` was taken from the deposit, and is owed to the host with their next payout. */
export class DepositCapturedEvent extends DomainEvent<
  DepositFact & { claimId: string; captured: number; at: string }
> {}
