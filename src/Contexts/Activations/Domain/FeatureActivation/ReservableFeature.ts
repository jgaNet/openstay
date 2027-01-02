/**
 * A feature the code declares may be reserved (ADR 223): its public name, in kebab case (`group-quotes`), which the routes, the
 * activation and the audit log name it by, and its description, in the product's words, which the community reads. Nothing else may
 * be reserved, so that no reservation names a feature no code checks.
 */
export interface ReservableFeature {
  name: string;
  description: string;
}

/** The features the code declares reservable, as the wiring is given them. */
export type ReservableFeatures = readonly ReservableFeature[];

/**
 * The reservable features of this release (the feature-reservations storm): a feature adds itself here, with the port of its own
 * context that asks Activations, and is taken out once it is open to everyone for good. The walk mode is the first (ADR 245).
 */
export const RESERVABLE_FEATURES: ReservableFeatures = [
  {
    name: 'walk-mode',
    description:
      'Le mode balade : de la musique en marchant, et un guide qui raconte les lieux devant lesquels on passe, puis indique le suivant.',
  },
];
