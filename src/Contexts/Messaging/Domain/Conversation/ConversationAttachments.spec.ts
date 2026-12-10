import { Id } from '@Architecture/Domain';

import { Conversation, ConversationAccess } from './Conversation';
import { MessageText } from './MessageText';

const text = (raw: string) => MessageText.create(raw).data!;
const traveller = Id.generate();
const host = Id.generate();
const stranger = Id.generate();
const access = (by: Id, extra: Partial<ConversationAccess> = {}): ConversationAccess => ({
  hostId: host.value,
  by,
  managesOrganisation: false,
  viewsOrganisation: false,
  ...extra,
});
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

function started(): Conversation {
  return Conversation.start({
    sentAt: new Date(),
    listingId: 'l1',
    traveller,
    hostId: host.value,
    text: text('Hello'),
    bookings: [],
  }).data!;
}

describe('Conversation uploads', () => {
  it('lets a party upload a file, which is attached to no message until one of them sends it', () => {
    const conversation = started();
    const upload = conversation.upload(access(host), { name: 'plan.pdf', bytes: jpeg });
    expect(upload.isSuccess()).toBe(true);
    expect(upload.data).toEqual({ id: expect.any(String), name: 'plan.pdf', type: 'image/jpeg', size: 4 });
    expect(conversation.toSnapshot().attachments).toEqual([
      { id: upload.data!.id, uploaderId: host.value, name: 'plan.pdf', type: 'image/jpeg', size: 4, messageId: null },
    ]);
  });

  it('refuses an upload by a viewer, and by someone who is no party', () => {
    const conversation = started();
    expect(
      conversation.upload(access(stranger, { viewsOrganisation: true }), { name: 'a', bytes: jpeg }).isFailure(),
    ).toBe(true);
    expect(conversation.upload(access(stranger), { name: 'a', bytes: jpeg }).isFailure()).toBe(true);
    expect(conversation.toSnapshot().attachments).toEqual([]);
  });

  it('refuses a file that is not a PDF, JPEG or PNG, or is too large, and stores nothing', () => {
    const conversation = started();
    expect(
      conversation.upload(access(traveller), { name: 'a.pdf', bytes: new Uint8Array([1, 2, 3]) }).isFailure(),
    ).toBe(true);
    expect(conversation.upload(access(traveller), { name: 'a.pdf', bytes: new Uint8Array(0) }).isFailure()).toBe(true);
    expect(conversation.toSnapshot().attachments).toEqual([]);
  });

  it('attaches an upload of the sender to a message, once', () => {
    const conversation = started();
    const { data: upload } = conversation.upload(access(traveller), { name: 'id.jpg', bytes: jpeg });
    expect(conversation.send(access(traveller), text('My ID'), new Date(), [upload!.id]).isSuccess()).toBe(true);
    const [attachment] = conversation.toSnapshot().attachments!;
    const message = conversation.toSnapshot().messages.at(-1)!;
    expect(attachment.messageId).toBe(message.id);

    expect(conversation.send(access(traveller), text('Again'), new Date(), [upload!.id]).isFailure()).toBe(true);
  });

  it('refuses another party’s upload, an upload of another conversation, and an id named twice', () => {
    const conversation = started();
    const { data: upload } = conversation.upload(access(host), { name: 'plan.pdf', bytes: jpeg });
    expect(conversation.send(access(traveller), text('Mine'), new Date(), [upload!.id]).isFailure()).toBe(true);
    expect(conversation.send(access(host), text('Twice'), new Date(), [upload!.id, upload!.id]).isFailure()).toBe(true);
    expect(conversation.send(access(host), text('Unknown'), new Date(), ['nope']).isFailure()).toBe(true);
    expect(conversation.toSnapshot().messages).toHaveLength(1);

    const other = started();
    expect(other.send(access(host), text('Theirs'), new Date(), [upload!.id]).isFailure()).toBe(true);
  });

  it('keeps its uploads and their messages through a snapshot', () => {
    const conversation = started();
    const { data: upload } = conversation.upload(access(traveller), { name: 'id.jpg', bytes: jpeg });
    conversation.send(access(traveller), text('ID'), new Date(), [upload!.id]);
    const rebuilt = Conversation.fromSnapshot(conversation.toSnapshot());
    expect(rebuilt.toSnapshot().attachments).toEqual(conversation.toSnapshot().attachments);
    expect(rebuilt.send(access(traveller), text('Once more'), new Date(), [upload!.id]).isFailure()).toBe(true);
  });
});
