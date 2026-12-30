import { Exception } from '@Architecture/Domain';

/** A guide is rated with a whole number of stars, from 1 to 5 (ADR 242). */
export class InvalidGuideRating extends Exception {
  constructor() {
    super({ service: 'Trips', type: 'InvalidGuideRating', message: 'A guide is rated from 1 to 5 stars', context: {} });
  }
}
