import { Exception } from '@Architecture/Domain';

type QuoteRule =
  | 'NotATraveller'
  | 'ListingNotPublished'
  | 'TooManyGuests'
  | 'CheckInInThePast'
  | 'NightsNotAvailable'
  | 'StayLengthNotTaken'
  | 'OwnListing';

/** Every refusal of a quote, one `type` per rule. */
export class QuoteException extends Exception {
  constructor(type: QuoteRule, message: string, context?: unknown) {
    super({ service: 'Booking', type, message, context });
  }
}

export class NotATraveller extends QuoteException {
  constructor(accountId: string) {
    super('NotATraveller', 'Only a traveller asks for a quote', { accountId });
  }
}

export class ListingNotPublished extends QuoteException {
  constructor(listingId: string) {
    super('ListingNotPublished', 'Only a published listing is quoted', { listingId });
  }
}

export class TooManyGuests extends QuoteException {
  constructor(guests: number, capacity: number) {
    super('TooManyGuests', 'The listing does not take that many guests', { guests, capacity });
  }
}

export class CheckInInThePast extends QuoteException {
  constructor(checkIn: string, today: string) {
    super('CheckInInThePast', 'A check-in is today or later', { checkIn, today });
  }
}

export class NightsNotAvailable extends QuoteException {
  constructor(listingId: string, nights: string[]) {
    super('NightsNotAvailable', 'One of the nights of the stay cannot be booked', { listingId, nights });
  }
}

export class StayLengthNotTaken extends QuoteException {
  constructor(nights: number, minNights: number, maxNights: number) {
    super('StayLengthNotTaken', 'The listing does not take a stay that long', { nights, minNights, maxNights });
  }
}

export class OwnListing extends QuoteException {
  constructor(listingId: string) {
    super('OwnListing', 'A host does not ask for a quote of their own listing', { listingId });
  }
}
