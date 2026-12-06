import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to be described by exactly these settings, in this order: the set replaces the one before. */
export class DeclareSettingsCommandEvent extends CommandEvent<{ listingId: string; settings: string[] }> {}
