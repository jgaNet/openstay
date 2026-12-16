import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the next listing photos kept before ADR 157 to be written again through the normaliser, with no metadata (ADR 160): the
 * jobs send it on their timer, by nobody, until none is owed. It names no one, and the time is the handler's, read when it runs.
 */
export class RewriteListingPhotosCommandEvent extends CommandEvent<Record<string, never>> {}
