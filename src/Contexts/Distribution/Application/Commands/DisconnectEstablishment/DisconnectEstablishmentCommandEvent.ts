import { CommandEvent } from '@Architecture/Domain';

/** Asks for this: Disconnects the establishment from the channel manager: every night it had closed is opened, through Hotels. */
export class DisconnectEstablishmentCommandEvent extends CommandEvent<{ connectionId: string }> {}
