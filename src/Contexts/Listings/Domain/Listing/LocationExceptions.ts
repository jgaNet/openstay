import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/** A coordinate is a number of degrees, not missing and not text. */
export class CoordinateNotANumber extends Exception {
  constructor({ coordinate, value }: { coordinate: string; value: number }) {
    super({
      service: SERVICE,
      type: 'CoordinateNotANumber',
      message: 'A coordinate is a number of degrees',
      context: { coordinate, value: String(value) },
    });
  }
}

/** A latitude is from -90 to 90 degrees, a longitude from -180 to 180. */
export class CoordinateOutOfRange extends Exception {
  constructor({ coordinate, degrees }: { coordinate: string; degrees: number }) {
    super({
      service: SERVICE,
      type: 'CoordinateOutOfRange',
      message: 'A latitude is from -90 to 90 degrees, a longitude from -180 to 180',
      context: { coordinate, degrees },
    });
  }
}
