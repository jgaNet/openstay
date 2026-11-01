import { CommandEvent } from '@Architecture/Domain';

/** A host sets the shortest and the longest stay of one of its listings, in nights. */
export class SetStayLimitsCommandEvent extends CommandEvent<{ id: string; minNights: number; maxNights: number }> {}
