import { CommandEvent } from '@Architecture/Domain';

/** Asks for this: Pauses the connection: what the channel manager sends is recorded and applied to nothing until it is resumed. */
export class PauseConnectionCommandEvent extends CommandEvent<{ connectionId: string }> {}
