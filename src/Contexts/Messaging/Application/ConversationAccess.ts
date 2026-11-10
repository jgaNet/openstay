import { Id } from '@Architecture/Domain';

import { ConversationAccess } from '@Contexts/Messaging/Domain/Conversation/Conversation';
import { ListingFacts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

/** Who the caller is to a conversation about the listing, from the facts Listings states for it. */
export function accessOf(facts: ListingFacts, by: Id): ConversationAccess {
  return {
    hostId: facts.hostId,
    by,
    managesOrganisation: facts.managesOrganisation,
    viewsOrganisation: facts.viewsOrganisation,
  };
}
