import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/** A stay limit is a whole number of nights, from 1 to 365. */
export class StayLimitsOutOfRange extends Exception {
  constructor({ minNights, maxNights }: { minNights: number; maxNights: number }) {
    super({
      service: SERVICE,
      type: 'StayLimitsOutOfRange',
      message: 'A stay is from 1 to 365 nights, in whole nights',
      context: { minNights, maxNights },
    });
  }
}

/** The shortest stay is not above the longest. */
export class StayLimitsInverted extends Exception {
  constructor({ minNights, maxNights }: { minNights: number; maxNights: number }) {
    super({
      service: SERVICE,
      type: 'StayLimitsInverted',
      message: 'The shortest stay is not above the longest',
      context: { minNights, maxNights },
    });
  }
}
