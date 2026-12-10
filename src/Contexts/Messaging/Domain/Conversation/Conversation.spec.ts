import { Id } from '@Architecture/Domain';

import { Conversation, ConversationAccess } from './Conversation';
import { MessageText } from './MessageText';
import { ConversationStartedEvent, MessageSentEvent } from './ConversationEvents';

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

describe('MessageText', () => {
  it('is 1 to 2,000 characters', () => {
    expect(MessageText.create('').isFailure()).toBe(true);
    expect(MessageText.create('a').isSuccess()).toBe(true);
    expect(MessageText.create('a'.repeat(2000)).isSuccess()).toBe(true);
    expect(MessageText.create('a'.repeat(2001)).isFailure()).toBe(true);
    expect(MessageText.create(12).isFailure()).toBe(true);
  });
});

describe('Conversation', () => {
  const start = (extra: { bookingId?: string | null; bookings?: string[] } = {}) =>
    Conversation.start({
      sentAt: new Date(),
      listingId: 'l1',
      traveller,
      hostId: host.value,
      text: text('Hello'),
      bookings: [],
      ...extra,
    });

  it('starts with the conversation and the first message recorded', () => {
    const started = start();
    expect(started.isSuccess()).toBe(true);
    expect(started.data!.pullDomainEvents().map(each => each.constructor.name)).toEqual([
      'ConversationStartedEvent',
      'MessageSentEvent',
    ]);
  });

  it('records the start with the host, the first text as written and when it was sent, so that Moderation can count it (feature 68)', () => {
    const sentAt = new Date('2026-03-01T10:00:00.000Z');
    const conversation = Conversation.start({
      listingId: 'l1',
      traveller,
      hostId: host.value,
      text: text('Hello there'),
      bookings: [],
      sentAt,
    }).data!;
    const [started] = conversation.pullDomainEvents() as [ConversationStartedEvent];
    expect(started.payload).toEqual({
      conversationId: conversation._id.value,
      listingId: 'l1',
      travellerId: traveller.value,
      hostId: host.value,
      text: 'Hello there',
      startedAt: '2026-03-01T10:00:00.000Z',
    });
  });

  it('records no start when a message is written in a conversation that exists', () => {
    const conversation = start().data!;
    conversation.pullDomainEvents();
    expect(conversation.send(access(traveller), text('Again'), new Date()).isSuccess()).toBe(true);
    expect(conversation.pullDomainEvents().map(each => each.constructor.name)).not.toContain(
      'ConversationStartedEvent',
    );
  });

  it('records each message with its id, its sender and both parties, so that the other side can be told (ADR 57)', () => {
    const conversation = start().data!;
    const [, started] = conversation.pullDomainEvents() as [unknown, MessageSentEvent];
    expect(started.payload).toMatchObject({
      senderId: traveller.value,
      travellerId: traveller.value,
      hostId: host.value,
    });

    const manager = Id.generate();
    expect(
      conversation.send(access(manager, { managesOrganisation: true }), text('Manager'), new Date()).isSuccess(),
    ).toBe(true);
    const [sent] = conversation.pullDomainEvents() as MessageSentEvent[];
    expect(sent.payload).toMatchObject({
      conversationId: expect.any(String),
      senderId: manager.value,
      travellerId: traveller.value,
      hostId: host.value,
    });
    expect(sent.payload.messageId).toEqual(expect.any(String));
  });

  it('is refused to the listing’s host, and about a booking the traveller does not have', () => {
    expect(
      Conversation.start({
        sentAt: new Date(),
        listingId: 'l1',
        traveller: host,
        hostId: host.value,
        text: text('Hi'),
        bookings: [],
      }).isFailure(),
    ).toBe(true);
    expect(start({ bookingId: 'b1', bookings: ['b2'] }).isFailure()).toBe(true);
    expect(start({ bookingId: 'b1', bookings: ['b1'] }).data!.bookingId).toBe('b1');
  });

  it('takes the messages of its parties, in order, and refuses a viewer and a stranger', () => {
    const conversation = start().data!;
    conversation.pullDomainEvents();
    expect(conversation.send(access(host), text('Answer'), new Date()).isSuccess()).toBe(true);
    expect(
      conversation.send(access(Id.generate(), { managesOrganisation: true }), text('Manager'), new Date()).isSuccess(),
    ).toBe(true);
    expect(
      conversation.send(access(Id.generate(), { viewsOrganisation: true }), text('Viewer'), new Date()).error?.type,
    ).toBe('ViewersDoNotWrite');
    expect(conversation.send(access(Id.generate()), text('Stranger'), new Date()).error?.type).toBe('NotFound');
    expect(conversation.toSnapshot().messages.map(each => each.text)).toEqual(['Hello', 'Answer', 'Manager']);
    expect(conversation.pullDomainEvents()).toHaveLength(2);
  });

  it('replaces the booking it is about, for its traveller only', () => {
    const conversation = start({ bookingId: 'b1', bookings: ['b1'] }).data!;
    expect(conversation.aboutBooking(host, 'b2', ['b2']).isFailure()).toBe(true);
    expect(conversation.aboutBooking(traveller, 'b3', ['b2']).isFailure()).toBe(true);
    expect(conversation.aboutBooking(traveller, 'b2', ['b2']).isSuccess()).toBe(true);
    expect(conversation.bookingId).toBe('b2');
  });

  it('is rebuilt from its snapshot without recording anything', () => {
    const snapshot = { ...start().data!.toSnapshot(), version: 3 };
    const rebuilt = Conversation.fromSnapshot(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(() =>
      Conversation.fromSnapshot({ ...snapshot, messages: [{ ...snapshot.messages[0], text: '' }] }),
    ).toThrow();
  });
});
