import { Exception } from '@Architecture/Domain';

/** An amount is a whole number of cents, 1 or more. */
export class InvalidClaimAmount extends Exception {
  constructor(amount: number) {
    super({
      service: 'Support',
      type: 'InvalidClaimAmount',
      message: 'An amount is a whole number of cents, 1 or more',
      context: { amount },
    });
  }
}

/** A description is 1 to 2,000 characters, and not only spaces. */
export class InvalidClaimDescription extends Exception {
  constructor(length: number) {
    super({
      service: 'Support',
      type: 'InvalidClaimDescription',
      message: 'A description is 1 to 2,000 characters, and not only spaces',
      context: { length },
    });
  }
}

/** An answer is a text of 1 to 2,000 characters. */
export class InvalidClaimAnswer extends Exception {
  constructor(length: number) {
    super({
      service: 'Support',
      type: 'InvalidClaimAnswer',
      message: 'An answer is 1 to 2,000 characters',
      context: { length },
    });
  }
}

/** A decision's note is 1 to 500 characters. */
export class InvalidDecisionNote extends Exception {
  constructor(length: number) {
    super({
      service: 'Support',
      type: 'InvalidDecisionNote',
      message: 'A decision note is 1 to 500 characters',
      context: { length },
    });
  }
}

/** An outcome is traveller, host or rejected. */
export class InvalidDecisionOutcome extends Exception {
  constructor(outcome: string) {
    super({
      service: 'Support',
      type: 'InvalidDecisionOutcome',
      message: 'An outcome is traveller, host or rejected',
      context: { outcome },
    });
  }
}

/** A decided amount is 1 cent up to the claim's amount. */
export class InvalidDecidedAmount extends Exception {
  constructor(amount: number, claimAmount: number) {
    super({
      service: 'Support',
      type: 'InvalidDecidedAmount',
      message: 'A decided amount is a whole number of cents, from 1 up to the claim amount',
      context: { amount, claimAmount },
    });
  }
}

/** Only a claim the traveller opened and decided for the traveller has an amount decided. */
export class DecidedAmountNotAllowed extends Exception {
  constructor(claimId: string) {
    super({
      service: 'Support',
      type: 'DecidedAmountNotAllowed',
      message: 'Only a claim the traveller opened and decided for the traveller has an amount decided',
      context: { claimId },
    });
  }
}

/** A claim is opened only on a stay that took place. */
export class StayDidNotTakePlace extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Support',
      type: 'StayDidNotTakePlace',
      message: 'A claim is opened on a stay that took place',
      context: { bookingId },
    });
  }
}

/** A claim is opened from the day after the check-out, up to 14 days after it. */
export class ClaimWindowClosed extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Support',
      type: 'ClaimWindowClosed',
      message: 'A claim is opened from the day after the check-out, up to 14 days after it',
      context: { bookingId },
    });
  }
}

/** A booking has one claim not yet decided at a time. */
export class ClaimAlreadyOpen extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Support',
      type: 'ClaimAlreadyOpen',
      message: 'The booking has a claim not yet decided',
      context: { bookingId },
    });
  }
}

/** A claim is answered once. */
export class ClaimAlreadyAnswered extends Exception {
  constructor(claimId: string) {
    super({
      service: 'Support',
      type: 'ClaimAlreadyAnswered',
      message: 'The claim is answered already',
      context: { claimId },
    });
  }
}

/** A claim is answered by the side that did not open it. */
export class NotTheOtherSide extends Exception {
  constructor(claimId: string) {
    super({
      service: 'Support',
      type: 'NotTheOtherSide',
      message: 'Only the other side of the stay answers a claim',
      context: { claimId },
    });
  }
}

/** A claim is decided once. */
export class ClaimAlreadyDecided extends Exception {
  constructor(claimId: string) {
    super({
      service: 'Support',
      type: 'ClaimAlreadyDecided',
      message: 'The claim is decided already',
      context: { claimId },
    });
  }
}

/** A damage is claimed only against a deposit the provider holds and no other claim took (the event-venues storm). */
export class NoDepositHeld extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Support',
      type: 'NoDepositHeld',
      message: 'This booking has no deposit held to claim a damage against',
      context: { bookingId },
    });
  }
}

/** A damage claimed is never more than the deposit held (the event-venues storm). */
export class DamageAboveDeposit extends Exception {
  constructor(amount: number, deposit: number) {
    super({
      service: 'Support',
      type: 'DamageAboveDeposit',
      message: 'A damage claimed is never more than the deposit held',
      context: { amount, deposit },
    });
  }
}

/** A damage is claimed before the deposit is released, three days after the event (the event-venues storm). */
export class DamageClaimTooLate extends Exception {
  constructor(releaseOn: string) {
    super({
      service: 'Support',
      type: 'DamageClaimTooLate',
      message: 'A damage is claimed before the deposit is released',
      context: { releaseOn },
    });
  }
}
