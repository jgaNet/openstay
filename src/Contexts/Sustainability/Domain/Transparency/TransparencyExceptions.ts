import { Exception } from '@Architecture/Domain';

/** A month is written YYYY-MM, a calendar month of 1 to 12 (feature 82). */
export class InvalidMonth extends Exception {
  constructor() {
    super({
      service: 'Sustainability',
      type: 'InvalidMonth',
      message: 'A month is written YYYY-MM',
    });
  }
}

/** Running costs are a whole number of cents, 0 or more (feature 82). */
export class InvalidRunningCosts extends Exception {
  constructor(amount: number) {
    super({
      service: 'Sustainability',
      type: 'InvalidRunningCosts',
      message: 'Running costs are a whole number of cents, 0 or more',
      context: { amount },
    });
  }
}
