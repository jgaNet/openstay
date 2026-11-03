import { CommandEvent } from '@Architecture/Domain';

/**
 * A signed-in host, or a manager of the listing's organisation, declares a booking's total paid directly, in cash or by a transfer they
 * arranged (feature 36). The payment reads `declared` and is never verified; OpenStay pays nothing for it. Anyone else is told there is no
 * payment for the booking, or that they may not declare it.
 */
export class DeclarePaidDirectlyCommandEvent extends CommandEvent<{ bookingId: string }> {}
