import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Conversation } from '@Contexts/Messaging/Domain/Conversation/Conversation';
import { MessageText } from '@Contexts/Messaging/Domain/Conversation/MessageText';
import { IConversationRepository } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationRepository';
import { accessOf } from '@Contexts/Messaging/Application/ConversationAccess';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';
import { ITravellerBookings } from '@Contexts/Messaging/Application/Ports/ITravellerBookings';

import { StartConversationCommandEvent } from './StartConversationCommandEvent';

/**
 * A traveller writes to the host of a published listing, or of one they have a booking of. The first message starts their
 * conversation about the listing; writing again adds to the same one, and two first messages sent at once make one conversation:
 * the store refuses the second as a conflict, and the handler runs again on what the first wrote. The answer is the conversation's id.
 */
export class StartConversationCommandHandler extends CommandHandler<StartConversationCommandEvent> {
  constructor(
    private readonly conversations: IConversationRepository,
    private readonly listings: IListingHosts,
    private readonly bookings: ITravellerBookings,
    private readonly clock: Clock = () => new Date(),
  ) {
    super();
  }

  async execute({ payload }: StartConversationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return by;

    const text = MessageText.create(payload.text);
    if (text.isFailure()) return text;

    const facts = await this.listings.findListing(payload.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Messaging', 'Listing not found'));

    const bookings = await this.bookings.findBookingIds(by.data.value, payload.listingId);
    if (!facts.published && bookings.length === 0) {
      return Result.fail(new NotFoundException('Messaging', 'Listing not found'));
    }

    const existing = await this.conversations.findByTravellerAndListing(by.data.value, payload.listingId);
    const bookingId = payload.bookingId ?? null;

    let conversation: Conversation;
    if (existing) {
      if (bookingId !== null) {
        const named = existing.aboutBooking(by.data, bookingId, bookings);
        if (named.isFailure()) return named;
      }
      const sent = existing.send(accessOf(facts, by.data), text.data, this.clock());
      if (sent.isFailure()) return sent;
      conversation = existing;
    } else {
      const started = Conversation.start({
        listingId: payload.listingId,
        traveller: by.data,
        hostId: facts.hostId,
        text: text.data,
        bookingId,
        bookings,
        sentAt: this.clock(),
      });
      if (started.isFailure()) return started;
      conversation = started.data;
    }

    const saved = await this.conversations.save(conversation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(conversation, context);
    return Result.ok({ id: conversation._id.value });
  }
}
