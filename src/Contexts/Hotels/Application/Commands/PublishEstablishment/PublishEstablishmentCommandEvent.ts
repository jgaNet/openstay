import { CommandEvent } from '@Architecture/Domain';

/** Asks for an establishment to be published: anyone reads it, and its room types are searched. */
export class PublishEstablishmentCommandEvent extends CommandEvent<{ establishmentId: string }> {}
