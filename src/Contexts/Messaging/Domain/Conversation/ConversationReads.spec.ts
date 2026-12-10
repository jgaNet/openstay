import { Id } from '@Architecture/Domain';

import { Conversation, ConversationAccess } from './Conversation';
import { MessageText } from './MessageText';

const text = (raw: string) => MessageText.create(raw).data!;
const traveller = Id.generate();
const host = Id.generate();
const access = (by: Id, extra: Partial<ConversationAccess> = {}): ConversationAccess => ({
  hostId: host.value,
  by,
  managesOrganisation: false,
  viewsOrganisation: false,
  ...extra,
});
const started = () =>
  Conversation.start({
    sentAt: new Date(),
    listingId: 'l1',
    traveller,
    hostId: host.value,
    text: text('Hello'),
    bookings: [],
  }).data!;

describe('Conversation read marks', () => {
  it('marks the conversation read for the reader alone, and records it', () => {
    const conversation = started();
    conversation.pullDomainEvents();

    expect(conversation.markReadBy(access(host)).isSuccess()).toBe(true);
    expect(conversation.pullDomainEvents().map(each => each.constructor.name)).toEqual(['ConversationReadEvent']);

    const snapshot = conversation.toSnapshot();
    expect(snapshot.reads).toEqual([{ readerId: host.value, messageId: snapshot.messages[0].id }]);
  });

  it('is refused to someone who does not read the conversation, as for one that is not there', () => {
    const conversation = started();
    const stranger = Id.generate();

    expect(conversation.markReadBy(access(stranger)).isFailure()).toBe(true);
    expect(conversation.toSnapshot().reads).toEqual([]);
  });

  it('is open to a viewer of the organisation, who reads and writes nothing', () => {
    const conversation = started();
    const viewer = Id.generate();

    expect(conversation.markReadBy(access(viewer, { viewsOrganisation: true })).isSuccess()).toBe(true);
    expect(conversation.toSnapshot().reads.map(each => each.readerId)).toEqual([viewer.value]);
  });

  it('reads through the last message at the time, and keeps it through storage', () => {
    const conversation = started();
    conversation.markReadBy(access(host));
    conversation.send(access(host), text('Answer'), new Date());

    const snapshot = conversation.toSnapshot();
    expect(snapshot.reads).toEqual([{ readerId: host.value, messageId: snapshot.messages[0].id }]);
    expect(Conversation.fromSnapshot(snapshot).toSnapshot().reads).toEqual(snapshot.reads);
  });
});
