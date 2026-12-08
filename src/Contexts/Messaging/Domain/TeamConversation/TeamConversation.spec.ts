import { Id } from '@Architecture/Domain';

import { MessageText } from '@Contexts/Messaging/Domain/Conversation/MessageText';

import { TeamConversation } from './TeamConversation';

const text = (raw: string) => MessageText.create(raw).data!;
const at = new Date('2026-12-08T10:00:00Z');
const later = new Date('2026-12-08T11:00:00Z');
const account = Id.generate();
const admin = Id.generate();
const asAccount = { by: account, asTeam: false };
const asTeam = { by: admin, asTeam: true };
const names = (conversation: TeamConversation) => conversation.pullDomainEvents().map(each => each.constructor.name);

describe('TeamConversation (ADR 132)', () => {
  it('is opened by the team, which records the message for the account', () => {
    const conversation = TeamConversation.open({ account, side: asTeam, text: text('Welcome'), sentAt: at }).data!;

    const [event] = conversation.pullDomainEvents();
    expect(event.constructor.name).toBe('TeamMessageSentEvent');
    expect(event.payload).toEqual(
      expect.objectContaining({
        accountId: account.value,
        senderId: admin.value,
        fromTeam: true,
        sentAt: at.toISOString(),
      }),
    );
    expect(conversation.toSnapshot().messages).toEqual([
      expect.objectContaining({ senderId: admin.value, fromTeam: true, text: 'Welcome', sentAt: at.toISOString() }),
    ]);
  });

  it('is opened by the account itself, writing to the team first', () => {
    const conversation = TeamConversation.open({ account, side: asAccount, text: text('Hello'), sentAt: at }).data!;
    expect(conversation.toSnapshot().messages[0]).toEqual(expect.objectContaining({ fromTeam: false }));
  });

  it('is answered by the account, and refused to anyone else, as for a conversation that is not there', () => {
    const conversation = TeamConversation.open({ account, side: asTeam, text: text('Welcome'), sentAt: at }).data!;
    conversation.pullDomainEvents();

    expect(conversation.write(asAccount, text('Thanks'), later).isSuccess()).toBe(true);
    expect(names(conversation)).toEqual(['TeamMessageSentEvent']);

    const stranger = { by: Id.generate(), asTeam: false };
    const refused = conversation.write(stranger, text('Me too'), later);
    expect(refused.isFailure() && refused.error.type).toBe('NotFound');
    expect(conversation.toSnapshot().messages).toHaveLength(2);
    expect(names(conversation)).toEqual([]);
  });

  it('is read by each side for itself: the account for itself, an administrator for the whole team', () => {
    const conversation = TeamConversation.open({ account, side: asTeam, text: text('Welcome'), sentAt: at }).data!;
    conversation.write(asAccount, text('Thanks'), later);
    conversation.pullDomainEvents();

    expect(conversation.readBy(asAccount).isSuccess()).toBe(true);
    expect(names(conversation)).toEqual(['TeamConversationReadEvent']);
    const read = conversation.toSnapshot();
    expect(read.accountReadThrough).toBe(read.messages[1].id);
    expect(read.teamReadThrough).toBeNull();

    expect(conversation.readBy(asTeam).isSuccess()).toBe(true);
    expect(conversation.toSnapshot().teamReadThrough).toBe(read.messages[1].id);
    expect(conversation.readBy({ by: Id.generate(), asTeam: false }).isFailure()).toBe(true);
  });

  it('is rebuilt from storage as it was, recording nothing, and throws on corrupted data', () => {
    const conversation = TeamConversation.open({ account, side: asTeam, text: text('Welcome'), sentAt: at }).data!;
    conversation.readBy(asAccount);
    const snapshot = conversation.toSnapshot();

    const rebuilt = TeamConversation.fromSnapshot({ ...snapshot, version: 3 });
    expect(rebuilt.toSnapshot()).toEqual({ ...snapshot, version: 3 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);

    const corrupted = { ...snapshot, messages: [{ ...snapshot.messages[0], text: '' }] };
    expect(() => TeamConversation.fromSnapshot(corrupted)).toThrow();
  });
});
