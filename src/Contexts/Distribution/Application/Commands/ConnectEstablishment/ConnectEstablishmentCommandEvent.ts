import { CommandEvent } from '@Architecture/Domain';

/** Asks for the establishment to be connected to its property in the channel manager, by the property's id there. */
export class ConnectEstablishmentCommandEvent extends CommandEvent<{ establishmentId: string; propertyId: string }> {}
