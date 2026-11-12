import { CommandEvent } from '@Architecture/Domain';

/** The signed-in host clears its trader information, so it is a private host again (request 78). */
export class ClearTraderInformationCommandEvent extends CommandEvent<Record<string, never>> {}
