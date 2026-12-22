import { Exception, NotFoundException } from '@Architecture/Domain';

const refusal = (type: string, message: string, context: Record<string, unknown> = {}) => ({
  service: 'Journeys',
  type,
  message,
  context,
});

/**
 * A journey that is not there, or is another account's: the two get the same answer, so that a journey's id tells nobody but its
 * owner that it exists (ADR 195).
 */
export const journeyNotFound = () => new NotFoundException('Journeys', 'Journey not found');

/** A place is a label of 1 to 120 characters, with a latitude and a longitude together, real ones, or neither. */
export class InvalidJourneyPlace extends Exception {
  constructor(reason: string) {
    super(refusal('InvalidJourneyPlace', `A place is a label and, if any, real coordinates: ${reason}`, { reason }));
  }
}

/** The dates are real days, YYYY-MM-DD, the departure after the arrival. */
export class InvalidJourneyDates extends Exception {
  constructor(checkIn: unknown, checkOut: unknown) {
    super(
      refusal('InvalidJourneyDates', 'The dates are two days, YYYY-MM-DD, the departure after the arrival', {
        checkIn,
        checkOut,
      }),
    );
  }
}

/** A party is one adult or more and zero children or more, each a whole number. */
export class InvalidJourneyParty extends Exception {
  constructor(adults: unknown, children: unknown) {
    super(
      refusal('InvalidJourneyParty', 'A party is at least one adult and zero children or more, in whole numbers', {
        adults,
        children,
      }),
    );
  }
}

/** A budget is a whole amount above zero in a minor unit; what it bounds, if said, is a night or the stay. */
export class InvalidJourneyBudget extends Exception {
  constructor(reason: string) {
    super(
      refusal('InvalidJourneyBudget', `A budget is an amount above zero, per night or for the stay: ${reason}`, {
        reason,
      }),
    );
  }
}

/** A journey abandoned is neither changed nor abandoned again. */
export class JourneyNotOpen extends Exception {
  constructor(status: string) {
    super(refusal('JourneyNotOpen', 'The journey is no longer open', { status }));
  }
}
