import { CommandEvent } from '@Architecture/Domain';

/** Asks for a page to take another name; the old one is free at once (the direct-channel storm). */
export class RenameHostPageCommandEvent extends CommandEvent<{ pageId: string; name: string }> {}
