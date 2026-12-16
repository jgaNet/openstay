import { expect } from '@jest/globals';

import { NotificationInbox } from './NotificationInbox';
import { NotificationsReadEvent } from './NotificationInboxEvents';

describe('the notifications inbox of an account', () => {
  it('has every notification new until the account reads', () => {
    const inbox = NotificationInbox.openFor('account-1');

    expect(inbox.isUnread(1)).toBe(true);
    expect(inbox.isUnread(40)).toBe(true);
  });

  it('marks a notification and every one before it as read, and records it', () => {
    const inbox = NotificationInbox.openFor('account-1');

    inbox.readUpTo({ noticeId: 'notice-7', position: 7 });

    expect(inbox.isUnread(3)).toBe(false);
    expect(inbox.isUnread(7)).toBe(false);
    expect(inbox.isUnread(8)).toBe(true);
    const events = inbox.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(NotificationsReadEvent);
    expect(events[0].payload).toEqual({ accountId: 'account-1', upTo: 'notice-7' });
  });

  it('only moves forward: marking an older notification changes nothing and records nothing', () => {
    const inbox = NotificationInbox.openFor('account-1');
    inbox.readUpTo({ noticeId: 'notice-7', position: 7 });
    inbox.pullDomainEvents();

    inbox.readUpTo({ noticeId: 'notice-3', position: 3 });
    inbox.readUpTo({ noticeId: 'notice-7', position: 7 });

    expect(inbox.isUnread(5)).toBe(false);
    expect(inbox.toSnapshot().readUpTo).toEqual({ noticeId: 'notice-7', position: 7 });
    expect(inbox.pullDomainEvents()).toEqual([]);
  });

  it('is rebuilt from storage as it was kept, recording nothing', () => {
    const inbox = NotificationInbox.fromSnapshot({
      id: 'inbox-1',
      accountId: 'account-1',
      readUpTo: { noticeId: 'notice-2', position: 2 },
      version: 3,
    });

    expect(inbox.isUnread(2)).toBe(false);
    expect(inbox.isUnread(3)).toBe(true);
    expect(inbox.version).toBe(3);
    expect(inbox.pullDomainEvents()).toEqual([]);
  });

  it('refuses corrupted storage', () => {
    expect(() =>
      NotificationInbox.fromSnapshot({
        id: 'inbox-1',
        accountId: 'account-1',
        readUpTo: { noticeId: '', position: 2 },
        version: 1,
      }),
    ).toThrow();
  });
});
