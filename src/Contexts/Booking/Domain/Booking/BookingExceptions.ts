import { Exception } from '@Architecture/Domain';

export class NotYourQuote extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotYourQuote',
      message: 'Only the traveller who asked for a quote books from it',
    });
  }
}

export class QuoteExpired extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'QuoteExpired', message: 'The quote is no longer valid: ask for a new one' });
  }
}

export class ListingNoLongerPublished extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'ListingNoLongerPublished', message: 'The listing is no longer published' });
  }
}
