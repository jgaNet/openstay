import { Id } from '@Architecture/Domain';

import { Conversation, ConversationAccess } from './Conversation';
import { MessageReportedEvent } from './ConversationEvents';
import { MessageText } from './MessageText';
import { ReportReason } from './ReportReason';

const text = (raw: string) => MessageText.create(raw).data!;
const reason = (raw = 'Scam') => ReportReason.create(raw).data!;
const traveller = Id.generate();
const host = Id.generate();
const manager = Id.generate();
const viewer = Id.generate();
const access = (by: Id, extra: Partial<ConversationAccess> = {}): ConversationAccess => ({
  hostId: host.value,
  by,
  managesOrganisation: false,
  viewsOrganisation: false,
  ...extra,
});
const asHost = access(host);
const asManager = access(manager, { managesOrganisation: true });
const asViewer = access(viewer, { viewsOrganisation: true });

describe('ReportReason', () => {
  it('is 1 to 500 characters', () => {
    expect(ReportReason.create('').isFailure()).toBe(true);
    expect(ReportReason.create('a'.repeat(500)).isSuccess()).toBe(true);
    expect(ReportReason.create('a'.repeat(501)).isFailure()).toBe(true);
    expect(ReportReason.create(3).isFailure()).toBe(true);
  });
});

describe('Conversation reports', () => {
  const messageIds = (c: Conversation) => c.toSnapshot().messages.map(each => each.id);
  const setup = () => {
    const conversation = Conversation.start({
      sentAt: new Date(),
      listingId: 'l1',
      traveller,
      hostId: host.value,
      text: text('From the traveller'),
      bookings: [],
    }).data!;
    conversation.send(asHost, text('From the host'), new Date());
    conversation.send(asManager, text('From the manager'), new Date());
    conversation.pullDomainEvents();
    return conversation;
  };

  it('lets the host side report a traveller message once, and records it with the id the report is born with', () => {
    const conversation = setup();
    const [fromTraveller] = messageIds(conversation);
    const reported = conversation.report(asManager, fromTraveller, reason(), new Date());
    expect(reported.isSuccess()).toBe(true);
    const [event] = conversation.pullDomainEvents() as MessageReportedEvent[];
    expect(event.payload).toMatchObject({
      reportId: reported.data,
      messageId: fromTraveller,
      senderId: traveller.value,
      reporterId: manager.value,
      reason: 'Scam',
    });
    expect(conversation.toSnapshot().reports).toHaveLength(1);
    expect(conversation.report(asManager, fromTraveller, reason(), new Date()).isFailure()).toBe(true);
    expect(conversation.report(asHost, fromTraveller, reason(), new Date()).isSuccess()).toBe(true);
  });

  it('lets the traveller report a message of the host side', () => {
    const conversation = setup();
    const [, fromHost, fromManager] = messageIds(conversation);
    expect(conversation.report(access(traveller), fromHost, reason(), new Date()).isSuccess()).toBe(true);
    expect(conversation.report(access(traveller), fromManager, reason(), new Date()).isSuccess()).toBe(true);
  });

  it('refuses a viewer, the sender, the same side, and what is not there', () => {
    const conversation = setup();
    const [fromTraveller, fromHost] = messageIds(conversation);
    expect(conversation.report(asViewer, fromTraveller, reason(), new Date()).error?.type).toBe(
      'CannotReportThisMessage',
    );
    expect(conversation.report(access(traveller), fromTraveller, reason(), new Date()).error?.type).toBe(
      'CannotReportThisMessage',
    );
    expect(conversation.report(asHost, fromHost, reason(), new Date()).error?.type).toBe('CannotReportThisMessage');
    expect(conversation.report(asManager, fromHost, reason(), new Date()).error?.type).toBe('CannotReportThisMessage');
    expect(conversation.report(access(traveller), 'nope', reason(), new Date()).isFailure()).toBe(true);
    expect(conversation.report(access(Id.generate()), fromTraveller, reason(), new Date()).isFailure()).toBe(true);
    expect(conversation.pullDomainEvents()).toEqual([]);
  });

  it('keeps the reports across a snapshot', () => {
    const conversation = setup();
    conversation.report(asHost, messageIds(conversation)[0], reason(), new Date());
    const again = Conversation.fromSnapshot(conversation.toSnapshot());
    expect(again.toSnapshot().reports).toEqual(conversation.toSnapshot().reports);
    expect(again.pullDomainEvents()).toEqual([]);
    expect(again.report(asHost, messageIds(again)[0], reason(), new Date()).error?.type).toBe('MessageAlreadyReported');
  });
});
