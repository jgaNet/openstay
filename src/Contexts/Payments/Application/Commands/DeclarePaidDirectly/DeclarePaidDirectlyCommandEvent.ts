import { CommandEvent } from '@Architecture/Domain';

/** The host, or a manager of the listing's organisation, declares a booking's payment paid directly: never verified, never through the provider. */
export class DeclarePaidDirectlyCommandEvent extends CommandEvent<{ id: string }> {}
