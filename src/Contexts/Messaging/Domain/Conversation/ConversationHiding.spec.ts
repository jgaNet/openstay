import { Id } from '@Architecture/Domain';

import { Conversation, ConversationAccess } from './Conversation';
import { MessageHiddenEvent, MessageShownAgainEvent } from './ConversationEvents';
import { MessageText } from './MessageText';
import { ReportReason } from './ReportReason';

const text = (raw: string) => MessageText.create(raw).data!;
const traveller = Id.generate();
const host = Id.generate();
const access = (by: Id): ConversationAccess => ({
  hostId: host.value,
  by,
  managesOrganisation: false,
  viewsOrganisation: false,
});

describe('Conversation hiding (an upheld report)', () => {
  const setup = () => {
    const conversation = Conversation.start({
      sentAt: new Date(),
      listingId: 'l1',
      traveller,
      hostId: host.value,
      text: text('From the traveller'),
      bookings: [],
    }).data!;
    conversation.send(access(host), text('From the host'), new Date());
    conversation.pullDomainEvents();
    const [fromTraveller, fromHost] = conversation.toSnapshot().messages.map(each => each.id);
    return { conversation, fromTraveller, fromHost };
  };

  it('hides the message and records MessageHidden with the conversation and the message', () => {
    const { conversation, fromTraveller } = setup();

    expect(conversation.hide(fromTraveller).isSuccess()).toBe(true);

    const [event] = conversation.pullDomainEvents() as MessageHiddenEvent[];
    expect(event).toBeInstanceOf(MessageHiddenEvent);
    expect(event.payload).toEqual({ conversationId: conversation.toSnapshot().id, messageId: fromTraveller });
    expect(conversation.toSnapshot().hiddenMessageIds).toEqual([fromTraveller]);
  });

  it('changes nothing and records nothing when the message is already hidden', () => {
    const { conversation, fromTraveller } = setup();
    conversation.hide(fromTraveller);
    conversation.pullDomainEvents();

    expect(conversation.hide(fromTraveller).isSuccess()).toBe(true);

    expect(conversation.pullDomainEvents()).toEqual([]);
    expect(conversation.toSnapshot().hiddenMessageIds).toEqual([fromTraveller]);
  });

  it('refuses a message that is not in the conversation, and changes nothing', () => {
    const { conversation } = setup();

    const refused = conversation.hide(Id.generate().value);

    expect(refused.isFailure()).toBe(true);
    expect(conversation.pullDomainEvents()).toEqual([]);
    expect(conversation.toSnapshot().hiddenMessageIds).toEqual([]);
  });

  it('keeps the hidden set when the conversation is rebuilt from its snapshot', () => {
    const { conversation, fromTraveller } = setup();
    conversation.hide(fromTraveller);

    const rebuilt = Conversation.fromSnapshot(conversation.toSnapshot());

    expect(rebuilt.toSnapshot().hiddenMessageIds).toEqual([fromTraveller]);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });

  it('refuses a report of a hidden message, as for a message that is not there', () => {
    const { conversation, fromTraveller } = setup();
    conversation.hide(fromTraveller);
    const reported = conversation.report(access(host), fromTraveller, ReportReason.create('Scam').data!, new Date());

    expect(reported.isFailure()).toBe(true);
  });

  it('shows a hidden message again when its decision is reversed, once (ADR 154)', () => {
    const { conversation, fromTraveller } = setup();
    conversation.hide(fromTraveller);
    conversation.pullDomainEvents();

    expect(conversation.showAgain(fromTraveller).isSuccess()).toBe(true);
    const [event] = conversation.pullDomainEvents();
    expect(event).toBeInstanceOf(MessageShownAgainEvent);
    expect(conversation.toSnapshot().hiddenMessageIds).toEqual([]);

    expect(conversation.showAgain(fromTraveller).isSuccess()).toBe(true);
    expect(conversation.pullDomainEvents()).toEqual([]);
    expect(conversation.showAgain(Id.generate().value).isFailure()).toBe(true);
  });
});
