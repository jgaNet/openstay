import { expect } from '@jest/globals';

import { NoticePreferences } from './NoticePreferences';
import { NoticePreferencesSetEvent } from './NoticePreferencesEvents';
import { NoticeKindAlwaysOn, NoticeValueNotBoolean, UnknownNoticeKind } from './NoticePreferencesExceptions';

describe('the notice preferences of an account (request 75)', () => {
  it('has every switchable kind on until its account turns it off', () => {
    const preferences = NoticePreferences.defaultsFor('account-1');

    expect(preferences.allows('booking-confirmed')).toBe(true);
    expect(preferences.allows('booking-requested')).toBe(true);
    expect(preferences.allows('message')).toBe(true);
  });

  it('turns off the kinds it names, and leaves the others as they were', () => {
    const preferences = NoticePreferences.defaultsFor('account-1');

    expect(preferences.set({ message: false }).isSuccess()).toBe(true);

    expect(preferences.allows('message')).toBe(false);
    expect(preferences.allows('booking-confirmed')).toBe(true);
    expect(preferences.allows('booking-requested')).toBe(true);
  });

  it('turns a kind on again', () => {
    const preferences = NoticePreferences.defaultsFor('account-1');
    preferences.set({ message: false });

    preferences.set({ message: true });

    expect(preferences.allows('message')).toBe(true);
  });

  it('keeps the always-on kinds on: a notice of payments or of security is always sent', () => {
    const preferences = NoticePreferences.defaultsFor('account-1');

    expect(preferences.allows('booking-cancelled')).toBe(true);
  });

  it('refuses to turn off an always-on kind, and changes nothing, not even the other kinds it named', () => {
    const preferences = NoticePreferences.defaultsFor('account-1');

    const refused = preferences.set({ message: false, 'booking-cancelled': false });

    expect(refused.isFailure()).toBe(true);
    expect(refused.error).toBeInstanceOf(NoticeKindAlwaysOn);
    expect(preferences.allows('message')).toBe(true);
    expect(preferences.pullDomainEvents()).toEqual([]);
  });

  it('accepts an always-on kind named as on, and records nothing for it', () => {
    const preferences = NoticePreferences.defaultsFor('account-1');

    expect(preferences.set({ 'email-verification': true }).isSuccess()).toBe(true);
    expect(preferences.pullDomainEvents()).toEqual([]);
  });

  it('refuses a kind that does not exist, and changes nothing', () => {
    const preferences = NoticePreferences.defaultsFor('account-1');

    const refused = preferences.set({ message: false, sms: false });

    expect(refused.error).toBeInstanceOf(UnknownNoticeKind);
    expect(preferences.allows('message')).toBe(true);
  });

  it('refuses a value that is not a boolean, and changes nothing', () => {
    const preferences = NoticePreferences.defaultsFor('account-1');

    const refused = preferences.set({ message: 'no' });

    expect(refused.error).toBeInstanceOf(NoticeValueNotBoolean);
    expect(preferences.allows('message')).toBe(true);
  });

  it('records one event with the kinds the change named, and none for a change that names nothing', () => {
    const preferences = NoticePreferences.defaultsFor('account-1');

    preferences.set({});
    expect(preferences.pullDomainEvents()).toEqual([]);

    preferences.set({ message: false });
    const events = preferences.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(NoticePreferencesSetEvent);
    expect(events[0].payload).toEqual({ accountId: 'account-1', changes: { message: false } });
  });

  it('is rebuilt from its snapshot with the values it was kept with, and records nothing', () => {
    const preferences = NoticePreferences.fromSnapshot({
      id: 'preferences-1',
      accountId: 'account-1',
      values: { 'booking-confirmed': false, 'booking-requested': true, message: false, 'booking-withdrawn': false },
      version: 3,
    });

    expect(preferences.allows('booking-confirmed')).toBe(false);
    expect(preferences.allows('message')).toBe(false);
    expect(preferences.allows('booking-withdrawn')).toBe(false);
    expect(preferences.pullDomainEvents()).toEqual([]);
    expect(preferences.toSnapshot().version).toBe(3);
  });
});
