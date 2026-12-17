import { CommandEvent } from '@Architecture/Domain';

/** The signed-in person ends every session of the account, the one it asks from included (ADR 155). */
export class EndSessionsCommandEvent extends CommandEvent<Record<string, never>> {}
