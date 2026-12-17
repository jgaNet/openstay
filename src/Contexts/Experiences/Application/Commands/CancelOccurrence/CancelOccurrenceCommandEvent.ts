import { CommandEvent } from '@Architecture/Domain';

/** Asks for an occurrence of an experience to be cancelled. */
export class CancelOccurrenceCommandEvent extends CommandEvent<{ occurrenceId: string }> {}
