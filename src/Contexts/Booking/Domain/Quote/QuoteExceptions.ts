import { Exception } from '@Architecture/Domain';

export class NotATraveller extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'NotATraveller', message: 'Only a traveller asks what a stay costs' });
  }
}

export class HostOfListing extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'HostOfListing', message: 'The host of a listing does not quote its own stay' });
  }
}

export class ListingNotPublished extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'ListingNotPublished',
      message: 'A stay is quoted for a published listing only',
    });
  }
}

export class InvalidGuests extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'InvalidGuests', message: 'The guests are a whole number, at least 1' });
  }
}

export class TooManyGuests extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'TooManyGuests', message: 'The listing does not take that many guests' });
  }
}

export class CheckInInPast extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'CheckInInPast', message: 'The check-in is not before today' });
  }
}

export class StayTooShort extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'StayTooShort', message: 'The stay is shorter than the listing takes' });
  }
}

export class StayTooLong extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'StayTooLong', message: 'The stay is longer than the listing takes' });
  }
}

export class NightsNotBookable extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'NightsNotBookable', message: 'One of the nights cannot be booked' });
  }
}

export class NoticeTooShort extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NoticeTooShort',
      message: 'The stay starts with less notice than the listing takes',
    });
  }
}

export class AdvanceTooLong extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'AdvanceTooLong',
      message: 'The stay starts further ahead than the listing takes',
    });
  }
}

export class CheckInDayNotAllowed extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'CheckInDayNotAllowed',
      message: 'The stay starts on a day of the week the listing does not take check-ins on',
    });
  }
}

export class CheckOutDayNotAllowed extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'CheckOutDayNotAllowed',
      message: 'The stay ends on a day of the week the listing does not take check-outs on',
    });
  }
}

export class PromotionCodeNotUsable extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'PromotionCodeNotUsable',
      message: 'The promotion code is not known on this listing, or it has no use left',
    });
  }
}
