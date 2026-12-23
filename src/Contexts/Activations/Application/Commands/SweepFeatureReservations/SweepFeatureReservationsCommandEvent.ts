import { CommandEvent } from '@Architecture/Domain';

/**
 * The leader's sweep of the reservations (the feature-reservations storm), sent by its timer and by no client: tells the
 * reservations that end within thirty days, and opens those whose date passed.
 */
export class SweepFeatureReservationsCommandEvent extends CommandEvent<Record<string, never>> {}
