/**
 * Whether a feature reserved to chosen accounts is open to an account now (ADR 223, ADR 245): the walk mode is the first. Trips owns
 * the question; Activations keeps the reservations, and the answer comes from an adapter over its read model.
 */
export interface ITripFeatures {
  isOpenTo(feature: TripFeature, accountId: string): Promise<boolean>;
}

/** The features of Trips that may be reserved. */
export type TripFeature = 'walk-mode';
