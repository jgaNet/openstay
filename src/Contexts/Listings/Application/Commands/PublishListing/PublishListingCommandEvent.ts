import { CommandEvent } from '@Architecture/Domain';

/** A host publishes a draft or a suspended listing: travellers can find and book it. */
export class PublishListingCommandEvent extends CommandEvent<{ id: string }> {}
