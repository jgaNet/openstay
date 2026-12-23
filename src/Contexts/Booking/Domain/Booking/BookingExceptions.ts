import { Exception } from '@Architecture/Domain';

/** Only an account that is a host reads a host's dashboard. */
export class NotAHost extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'NotAHost', message: 'Only a host may read their bookings and occupancy' });
  }
}

/** A booking's source is one of hostPage, widget, search or link, or none (the direct-channel storm). */
export class UnknownBookingSource extends Exception {
  constructor(source: unknown) {
    super({
      service: 'Booking',
      type: 'UnknownBookingSource',
      message: 'A booking comes from hostPage, widget, search or link, or says nothing',
      context: { source: String(source) },
    });
  }
}

/** A year is written YYYY, four digits, from 1000 to 9998 (the direct-channel storm, as the earnings by month read it). */
export class InvalidBookingSourcesYear extends Exception {
  constructor(year: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidBookingSourcesYear',
      message: 'A year is written YYYY, four digits, as in 2026',
      context: { year: String(year) },
    });
  }
}

/** A traveller books from a quote of their own. */
export class QuoteNotTheTravellers extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'QuoteNotTheTravellers',
      message: 'A traveller books from a quote of their own',
    });
  }
}

/** A quote is booked from while it is valid. */
export class QuoteExpired extends Exception {
  constructor(validUntil: string) {
    super({
      service: 'Booking',
      type: 'QuoteExpired',
      message: 'The quote is no longer valid',
      context: { validUntil },
    });
  }
}

/** A stay is booked at a published listing only. */
export class ListingNoLongerPublished extends Exception {
  constructor(status: string) {
    super({
      service: 'Booking',
      type: 'ListingNoLongerPublished',
      message: 'A stay is booked at a published listing only',
      context: { status },
    });
  }
}

/**
 * A stay is not booked for a closed account, as its traveller or as its host (ADR 52, ADR 224): a booking asked while the account was
 * closing, or by a session the closing has not yet refused, is refused rather than made for an account that keeps no stay to come.
 */
export class AccountIsClosed extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'AccountIsClosed',
      message: 'A stay is not booked for a closed account, as traveller or as host',
    });
  }
}

/** A listing of a suspended host is not quoted, held or booked, and is left out of search (request 66). */
export class HostSuspended extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'HostSuspended',
      message: 'A listing of a suspended host is not quoted, held or booked',
    });
  }
}

/**
 * A listing an administrator marked as an example shows Akoste and is booked by nobody: it is not quoted, held or booked. It is
 * still found in search, and the price of a stay at it is still read.
 */
/** A test account books test listings only (ADR 212): a real host's listing is never asked by one. */
export class NotATestListing extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotATestListing',
      message: 'A test account quotes, holds and books test listings only',
    });
  }
}

export class ExampleListing extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'ExampleListing',
      message: 'An example listing is not quoted, held or booked',
    });
  }
}

/** A key that identifies a booking request is text of 1 to 255 characters. */
export class InvalidIdempotencyKey extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'InvalidIdempotencyKey',
      message: 'An Idempotency-Key is text of 1 to 255 characters',
    });
  }
}

/** Only the host of the listing accepts or declines a request for it. */
export class NotTheBookingHost extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotTheBookingHost',
      message: 'Only the host of the listing accepts or declines a request for it',
    });
  }
}

/** A request is accepted or declined while it waits for its decision: this booking is already decided. */
export class BookingNotRequested extends Exception {
  constructor(status: string) {
    super({
      service: 'Booking',
      type: 'BookingNotRequested',
      message: 'Only a request waiting for its host can be accepted or declined',
      context: { status },
    });
  }
}

/** A request is no longer accepted or declined once its time has passed: it expired, and its nights are free. */
export class RequestExpired extends Exception {
  constructor(expiresAt: string) {
    super({
      service: 'Booking',
      type: 'RequestExpired',
      message: 'The request expired before its host decided, and can no longer be accepted or declined',
      context: { expiresAt },
    });
  }
}

/** The sweep expires a request only once its time has passed. */
export class RequestNotExpired extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'RequestNotExpired',
      message: 'A request expires only once its time has passed',
    });
  }
}

/** A booking is cancelled by the traveller who made it, or by the host of its listing, and by nobody else. */
export class NotABookingParty extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotABookingParty',
      message: 'Only the traveller who made a booking, or the host of its listing, cancels it',
    });
  }
}

/** A booking's dates are changed by the traveller who made it, and by nobody else. */
export class NotTheBookingTraveller extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotTheBookingTraveller',
      message: 'Only the traveller who made a booking changes its dates',
    });
  }
}

/** Only a confirmed booking has its dates changed: this one is a request, or it is no longer a stay. */
export class BookingDatesNotChangeable extends Exception {
  constructor(status: string) {
    super({
      service: 'Booking',
      type: 'BookingDatesNotChangeable',
      message: 'Only a confirmed booking has its dates changed',
      context: { status },
    });
  }
}

/**
 * Only a confirmed booking is cancelled, and only once: this one is not confirmed any more. A request still waiting for its host is
 * withdrawn by its traveller's cancellation (the withdraw-a-request storm); its host declines it, and one no longer waiting is refused.
 */
export class BookingNotConfirmed extends Exception {
  constructor(status: string) {
    super({
      service: 'Booking',
      type: 'BookingNotConfirmed',
      message: 'Only a confirmed booking, or a request its traveller withdraws, is cancelled, and only once',
      context: { status },
    });
  }
}

/** A booking whose payment is under way or paid keeps its dates: they can no longer change (ADR 32). */
export class BookingPaymentStarted extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'BookingPaymentStarted',
      message: 'A booking whose payment is under way or paid can no longer change its dates',
    });
  }
}

/** A booking is paid, so it cannot lapse: its payment reached the provider's word first (ADR 34). */
export class BookingIsPaid extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'BookingIsPaid', message: 'A paid booking does not lapse' });
  }
}

/** A proof of transfer holds the booking's lapse while the host side checks it (feature 73). */
export class BookingLapseHeld extends Exception {
  constructor(proofId: string) {
    super({
      service: 'Booking',
      type: 'BookingLapseHeld',
      message: 'A booking does not lapse while the host side checks a proof of transfer',
      context: { proofId },
    });
  }
}

/** A booking lapses only once its payment's deadline has passed (ADR 34). */
export class PaymentNotOverdue extends Exception {
  constructor(dueBy: string) {
    super({
      service: 'Booking',
      type: 'PaymentNotOverdue',
      message: 'A booking lapses only once its payment is past its deadline',
      context: { dueBy },
    });
  }
}

/** Only a confirmed booking lapses, and only once: a request, a cancelled or an already lapsed booking does not (ADR 34). */
export class BookingNotLapsable extends Exception {
  constructor(status: string) {
    super({
      service: 'Booking',
      type: 'BookingNotLapsable',
      message: 'Only a confirmed booking that is not paid lapses',
      context: { status },
    });
  }
}

/** The arrival is confirmed by the traveller who made the booking, and by nobody else. */
export class NotTheArrivingTraveller extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotTheArrivingTraveller',
      message: 'Only the traveller who made a booking confirms its arrival',
    });
  }
}

/** An arrival is confirmed for a confirmed booking that is paid: this one is not confirmed, or not paid yet. */
export class ArrivalNotConfirmable extends Exception {
  constructor(status: string, paid: boolean) {
    super({
      service: 'Booking',
      type: 'ArrivalNotConfirmable',
      message: 'Only the arrival of a confirmed booking that is paid is confirmed',
      context: { status, paid },
    });
  }
}

/** An arrival is confirmed from its check-in day on, never before. */
export class ArrivalNotYet extends Exception {
  constructor(checkIn: string) {
    super({
      service: 'Booking',
      type: 'ArrivalNotYet',
      message: 'An arrival is confirmed from its check-in day on',
      context: { checkIn },
    });
  }
}

/** An arrival is settled once: confirmed by its traveller, or presumed 24 hours after the arrival time. */
export class ArrivalAlreadySettled extends Exception {
  constructor(how: string) {
    super({
      service: 'Booking',
      type: 'ArrivalAlreadySettled',
      message: 'An arrival is settled once, confirmed or presumed',
      context: { how },
    });
  }
}

/** The arrival instructions are read by the traveller of a paid booking from the day before the arrival on. */
export class ArrivalInstructionsNotYet extends Exception {
  constructor(from: string) {
    super({
      service: 'Booking',
      type: 'ArrivalInstructionsNotYet',
      message: 'The arrival instructions are read by the traveller of a paid booking from the day before the arrival',
      context: { from },
    });
  }
}

/**
 * A booking whose arrival is settled is no longer cancelled (ADR 140): the host's payout is released at that moment, so a cancellation
 * would refund the traveller with money the host was paid. What went wrong with a stay is a claim (ADR 118).
 */
export class BookingNoLongerCancellable extends Exception {
  constructor(how: string) {
    super({
      service: 'Booking',
      type: 'BookingNoLongerCancellable',
      message: 'This stay has begun and its arrival is settled: it is no longer cancelled; open a claim instead',
      context: { how },
    });
  }
}

/** A free stay is asked for with a message that introduces the traveller to the host (the free-hosting storm). */
export class IntroductionMissing extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'IntroductionMissing',
      message: 'A free stay is asked for with a message that introduces you to the host',
    });
  }
}

/** An introduction is at most 2000 characters (the free-hosting storm). */
export class IntroductionTooLong extends Exception {
  constructor(length: number) {
    super({
      service: 'Booking',
      type: 'IntroductionTooLong',
      message: 'An introduction is at most 2000 characters',
      context: { length, max: 2000 },
    });
  }
}

/** A free stay whose host asks for it is asked for by a traveller whose card the provider verified, never charged (the free-hosting storm). */
export class CardNotVerified extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'CardNotVerified',
      message: 'The host asks for your card to be verified before a free stay; it is never charged',
    });
  }
}

/** A venue is asked for an event it takes (the event-venues storm). */
export class EventTypeNotTaken extends Exception {
  constructor(eventType: unknown, taken: string[]) {
    super({
      service: 'Booking',
      type: 'EventTypeNotTaken',
      message: 'The venue does not take this event',
      context: { eventType, taken },
    });
  }
}
