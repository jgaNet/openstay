import { Exception } from '@Architecture/Domain';

export class InvalidPromotionCode extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'InvalidPromotionCode',
      message:
        'A promotion code is 4 to 20 letters and digits, a percentage is a whole number from 1 to 50, and a number of uses is a whole number of 1 or more',
    });
  }
}

export class PromotionCodeTaken extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'PromotionCodeTaken',
      message: 'The listing already has a promotion code of that name',
    });
  }
}

export class PromotionCodeNoUseLeft extends Exception {
  constructor() {
    super({ service: 'Pricing', type: 'PromotionCodeNoUseLeft', message: 'The promotion code has no use left' });
  }
}
