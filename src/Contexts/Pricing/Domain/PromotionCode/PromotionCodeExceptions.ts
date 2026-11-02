import { Exception } from '@Architecture/Domain';

const SERVICE = 'Pricing';

/** A code is refused when it is not 4 to 20 letters and digits, its percentage not a whole number from 1 to 50, or its uses not a whole number, 1 or more. */
export class PromotionCodeInvalid extends Exception {
  constructor({ code, percent, uses }: { code: unknown; percent: unknown; uses: unknown }) {
    super({
      service: SERVICE,
      type: 'PromotionCodeInvalid',
      message:
        'A promotion code is 4 to 20 letters and digits, takes a whole percentage from 1 to 50 off the nights, and has 1 or more uses',
      context: { code, percent, uses },
    });
  }
}

/** A listing has one code of each spelling: a code it already has cannot be created again. */
export class PromotionCodeTaken extends Exception {
  constructor({ listingId, code }: { listingId: string; code: string }) {
    super({
      service: SERVICE,
      type: 'PromotionCodeTaken',
      message: 'This listing already has a promotion code of that name',
      context: { listingId, code },
    });
  }
}

/** A code is not usable when it is unknown on the listing, or has no use left. */
export class PromotionCodeNotUsable extends Exception {
  constructor({ listingId, code }: { listingId: string; code: string }) {
    super({
      service: SERVICE,
      type: 'PromotionCodeNotUsable',
      message: 'The promotion code is unknown on this listing, or has no use left',
      context: { listingId, code },
    });
  }
}
