import { Id } from '@Architecture/Domain';

import { MessageText } from '@Contexts/Messaging/Domain/Conversation/MessageText';

import { Audience } from './Audience';
import { Broadcast } from './Broadcast';

const text = MessageText.create('The terms change on 1 January').data!;
const at = new Date('2026-12-08T10:00:00Z');
const admin = Id.generate();
const refusal = (result: { isFailure(): boolean; error?: unknown }) =>
  result.isFailure() ? (result.error as { type: string }).type : null;

describe('Audience (ADR 133)', () => {
  it('is chosen accounts, each once, or a group that names none', () => {
    expect(Audience.create({ kind: 'accounts', accountIds: ['a', 'b', 'a'] }).data!.accountIds).toEqual(['a', 'b']);
    for (const kind of ['hosts', 'travellers', 'everyone']) expect(Audience.create({ kind }).data!.kind).toBe(kind);
  });

  it('is refused, InvalidAudience, for an unknown kind, ids for a group, no id or more than 500 chosen', () => {
    expect(refusal(Audience.create({ kind: 'admins' }))).toBe('InvalidAudience');
    expect(refusal(Audience.create({ kind: 'hosts', accountIds: ['a'] }))).toBe('InvalidAudience');
    expect(refusal(Audience.create({ kind: 'accounts', accountIds: [] }))).toBe('InvalidAudience');
    expect(refusal(Audience.create({ kind: 'accounts', accountIds: [''] }))).toBe('InvalidAudience');
    const many = Array.from({ length: 501 }, (_, i) => `a${i}`);
    expect(refusal(Audience.create({ kind: 'accounts', accountIds: many }))).toBe('InvalidAudience');
    expect(Audience.create({ kind: 'accounts', accountIds: many.slice(0, 500) }).isSuccess()).toBe(true);
  });
});

describe('Broadcast (ADR 133)', () => {
  it('is sent to the accounts the audience holds, and recorded once with how many it reached', () => {
    const audience = Audience.create({ kind: 'hosts' }).data!;
    const broadcast = Broadcast.toAudience({ by: admin, audience, recipients: ['h1', 'h2', 'h1'], text, sentAt: at });

    expect(broadcast.data!.recipients).toEqual(['h1', 'h2']);
    const events = broadcast.data!.pullDomainEvents();
    expect(events.map(each => each.constructor.name)).toEqual(['BroadcastSentEvent']);
    expect(events[0].payload).toEqual(
      expect.objectContaining({ adminId: admin.value, kind: 'hosts', accountIds: [], recipients: 2, text: text.value }),
    );
  });

  it('refuses a chosen account that is not open, UnknownRecipients, naming it', () => {
    const audience = Audience.create({ kind: 'accounts', accountIds: ['a', 'closed'] }).data!;
    const refused = Broadcast.toAudience({ by: admin, audience, recipients: ['a'], text, sentAt: at });
    expect(refusal(refused)).toBe('UnknownRecipients');
    expect((refused.error as { context: unknown }).context).toEqual({ accountIds: ['closed'] });
  });

  it('refuses an audience that holds nobody, NoRecipients', () => {
    const audience = Audience.create({ kind: 'travellers' }).data!;
    expect(refusal(Broadcast.toAudience({ by: admin, audience, recipients: [], text, sentAt: at }))).toBe(
      'NoRecipients',
    );
  });

  it('is rebuilt from storage as it was, recording nothing', () => {
    const audience = Audience.create({ kind: 'accounts', accountIds: ['a'] }).data!;
    const broadcast = Broadcast.toAudience({ by: admin, audience, recipients: ['a'], text, sentAt: at }).data!;
    const snapshot = broadcast.toSnapshot();
    const rebuilt = Broadcast.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
