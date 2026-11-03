import { CommandEvent } from '@Architecture/Domain';

/** A signed-in account closes itself: no payload, the account is the caller (docs/adr/0051-closing-an-account.md). */
export class CloseAccountCommandEvent extends CommandEvent<Record<string, never>> {}
