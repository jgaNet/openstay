import { Exception } from '@Architecture/Domain';

/** The provider's schedule gave a different fee each time it was asked: no card fee line could be stated, and the quote is refused. */
export class CardFeeNotSettled extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'CardFeeNotSettled',
      message: "The provider's fee did not settle on one amount for the payment",
    });
  }
}
