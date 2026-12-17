import { Exception } from '@Architecture/Domain';

/** The refusals of a promotion code: one class per rule, so that a client can act on each differently (ADR 47). */
export class InvalidPromotionCode extends Exception {
  constructor(code: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidPromotionCode',
      message: 'A new promotion code is 8 to 20 letters and digits',
      context: { code },
    });
  }
}

export class InvalidPromotionCodePercent extends Exception {
  constructor(percent: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidPromotionCodePercent',
      message: 'A promotion code gives a whole percentage from 1 to 50',
      context: { percent },
    });
  }
}

export class InvalidPromotionCodeUses extends Exception {
  constructor(uses: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidPromotionCodeUses',
      message: 'A promotion code has a whole number of uses, 1 or more',
      context: { uses },
    });
  }
}

export class PromotionCodeExists extends Exception {
  constructor(code: string) {
    super({
      service: 'Pricing',
      type: 'PromotionCodeExists',
      message: 'The listing already has a promotion code with this name',
      context: { code },
    });
  }
}

/** The code is not one the listing has, or it has no use left: the stay is not quoted with it, and a booking does not take it. */
export class PromotionCodeNotAvailable extends Exception {
  constructor(code: string) {
    super({
      service: 'Pricing',
      type: 'PromotionCodeNotAvailable',
      message: 'The promotion code is not known at this listing, or has no use left',
      context: { code },
    });
  }
}
