import { AccountWatch } from './AccountWatch';
import { AccountFlaggedEvent } from './AccountWatchEvents';

const start = Date.parse('2026-11-10T08:00:00.000Z');
const minutes = (n: number) => new Date(start + n * 60_000);
const hours = (n: number) => minutes(n * 60);

/** Every flag the watch recorded so far, kept across calls: pulling the events empties the aggregate's list. */
const recorded = new WeakMap<AccountWatch, AccountFlaggedEvent[]>();
const flagged = (watch: AccountWatch): AccountFlaggedEvent[] => {
  const pulled = watch
    .pullDomainEvents()
    .filter((each): each is AccountFlaggedEvent => each instanceof AccountFlaggedEvent);
  const all = [...(recorded.get(watch) ?? []), ...pulled];
  recorded.set(watch, all);
  return all;
};

const cancel = (watch: AccountWatch, n: number, at: Date) => watch.noteCancellation({ bookingId: `b${n}`, at });
const write = (watch: AccountWatch, host: string, at: Date, text = 'Is it free?', conversation = `c-${host}-${+at}`) =>
  watch.noteConversation({ conversationId: conversation, hostId: host, text, at });

describe('AccountWatch: many cancellations', () => {
  it('flags the account at the fourth cancellation in 24 hours, with the time of that cancellation', () => {
    const watch = AccountWatch.watch('a1');
    [0, 1, 2].forEach(n => cancel(watch, n, hours(n)));
    expect(flagged(watch)).toEqual([]);

    expect(cancel(watch, 3, hours(23)).isSuccess()).toBe(true);
    const [event] = flagged(watch);
    expect(event.payload).toEqual({
      flagId: expect.any(String),
      accountId: 'a1',
      kind: 'many-cancellations',
      at: hours(23).toISOString(),
    });
    expect(watch.toSnapshot().flags).toEqual([
      { id: event.payload.flagId, kind: 'many-cancellations', at: hours(23).toISOString() },
    ]);
  });

  it('counts only the 24 hours up to the cancellation', () => {
    const watch = AccountWatch.watch('a1');
    [0, 1, 2].forEach(n => cancel(watch, n, hours(n)));
    cancel(watch, 3, hours(24));
    expect(flagged(watch)).toEqual([]);
  });

  it('raises one flag of the kind a day, and a new one the next day', () => {
    const watch = AccountWatch.watch('a1');
    [0, 1, 2, 3, 4].forEach(n => cancel(watch, n, minutes(n)));
    expect(flagged(watch)).toHaveLength(1);

    const nextDay = new Date('2026-11-11T07:00:00.000Z');
    cancel(watch, 5, nextDay);
    expect(flagged(watch)).toHaveLength(2);
    expect(flagged(watch)[1].payload.at).toBe(nextDay.toISOString());
  });

  it('counts a booking once, however often it is told', () => {
    const watch = AccountWatch.watch('a1');
    [0, 1, 2, 2].forEach(n => cancel(watch, n, minutes(n)));
    expect(flagged(watch)).toEqual([]);
  });
});

describe('AccountWatch: the same message', () => {
  it('flags the account at the sixth host written the same first message in an hour', () => {
    const watch = AccountWatch.watch('a1');
    ['h1', 'h2', 'h3', 'h4', 'h5'].forEach((host, n) => write(watch, host, minutes(n)));
    expect(flagged(watch)).toEqual([]);

    write(watch, 'h6', minutes(59));
    expect(flagged(watch).map(each => each.payload)).toEqual([
      { flagId: expect.any(String), accountId: 'a1', kind: 'same-message', at: minutes(59).toISOString() },
    ]);
  });

  it('counts two listings of one host as one host', () => {
    const watch = AccountWatch.watch('a1');
    ['h1', 'h2', 'h3', 'h4', 'h5', 'h5'].forEach((host, n) => write(watch, host, minutes(n)));
    expect(flagged(watch)).toEqual([]);
  });

  it('counts only the same text, exactly, in the hour up to the message', () => {
    const watch = AccountWatch.watch('a1');
    ['h1', 'h2', 'h3', 'h4', 'h5'].forEach((host, n) => write(watch, host, minutes(n)));
    write(watch, 'h6', minutes(10), 'Is it free? ');
    write(watch, 'h7', minutes(60));
    expect(flagged(watch)).toEqual([]);
  });

  it('raises one flag of the kind a day', () => {
    const watch = AccountWatch.watch('a1');
    ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'].forEach((host, n) => write(watch, host, minutes(n)));
    expect(flagged(watch)).toHaveLength(1);
  });
});

describe('AccountWatch: storage', () => {
  it('is rebuilt from its snapshot without recording anything', () => {
    const watch = AccountWatch.watch('a1');
    [0, 1, 2, 3].forEach(n => cancel(watch, n, minutes(n)));
    const rebuilt = AccountWatch.fromSnapshot(watch.toSnapshot());
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(rebuilt.toSnapshot()).toEqual(watch.toSnapshot());
  });

  it('throws on corrupted data', () => {
    const snapshot = {
      ...AccountWatch.watch('a1').toSnapshot(),
      flags: [{ id: 'f', kind: 'same-message' as const, at: 'x' }],
    };
    expect(() => AccountWatch.fromSnapshot(snapshot)).toThrow();
  });
});
