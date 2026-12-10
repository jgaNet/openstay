import { Claim } from './Claim';
import {
  ClaimAlreadyAnswered,
  ClaimAlreadyDecided,
  ClaimAlreadyOpen,
  DecidedAmountNotAllowed,
  InvalidClaimAmount,
  InvalidClaimAnswer,
  InvalidClaimDescription,
  InvalidDecidedAmount,
  InvalidDecisionNote,
  InvalidDecisionOutcome,
  NotTheOtherSide,
} from './ClaimExceptions';
import { OpenedBy } from './DTOs';

/**
 * A claim on a stay (requests 71 and 72): opened by one side, answered once by the other, decided once by an administrator; only a
 * decision for the traveller on a claim the traveller opened moves an amount.
 */
const AT = new Date('2027-03-03T10:00:00Z');

const opened = (openedBy: OpenedBy = 'traveller', overrides: Partial<Parameters<typeof Claim.open>[0]> = {}) =>
  Claim.open({
    bookingId: 'booking-1',
    openedBy,
    openedById: `${openedBy}-1`,
    amount: 5000,
    description: 'The heating did not work',
    checkIn: '2027-03-02',
    checkOut: '2027-03-05',
    begun: true,
    alreadyUndecided: false,
    today: '2027-03-03',
    at: AT,
    ...overrides,
  });

const claim = (openedBy: OpenedBy = 'traveller') => {
  const made = opened(openedBy).data!;
  made.pullDomainEvents();
  return made;
};

describe('Claim: opening', () => {
  it('opens with its amount and description, and records ClaimOpened', () => {
    const made = opened().data!;
    expect(made.status).toBe('open');
    expect(made.toSnapshot()).toMatchObject({
      bookingId: 'booking-1',
      openedBy: 'traveller',
      amount: 5000,
      answer: null,
    });
    expect(made.pullDomainEvents().map(event => event.name)).toEqual(['ClaimOpenedEvent']);
  });

  it('refuses an amount that is not a whole number of cents of 1 or more, and an empty description', () => {
    for (const amount of [0, -1, 10.5])
      expect(opened('traveller', { amount }).error).toBeInstanceOf(InvalidClaimAmount);
    for (const description of ['', '   ', 'x'.repeat(2001)])
      expect(opened('traveller', { description }).error).toBeInstanceOf(InvalidClaimDescription);
  });

  it('refuses a second claim while one on the booking is undecided', () => {
    expect(opened('host', { alreadyUndecided: true }).error).toBeInstanceOf(ClaimAlreadyOpen);
  });
});

describe('Claim: answering', () => {
  it('is answered once, by the other side', () => {
    const made = claim('traveller');
    expect(made.answer({ text: 'It was fixed the same day', by: 'host-1', side: 'host', at: AT }).isSuccess()).toBe(
      true,
    );
    expect(made.status).toBe('answered');
    expect(made.pullDomainEvents().map(event => event.name)).toEqual(['ClaimAnsweredEvent']);

    const again = made.answer({ text: 'Again', by: 'host-1', side: 'host', at: AT });
    expect(again.error).toBeInstanceOf(ClaimAlreadyAnswered);
  });

  it('is not answered by the side that opened it, nor with an empty text', () => {
    const made = claim('traveller');
    expect(made.answer({ text: 'Me too', by: 'traveller-1', side: 'traveller', at: AT }).error).toBeInstanceOf(
      NotTheOtherSide,
    );
    expect(made.answer({ text: '', by: 'host-1', side: 'host', at: AT }).error).toBeInstanceOf(InvalidClaimAnswer);
    expect(made.status).toBe('open');
  });
});

describe('Claim: deciding', () => {
  const decide = (made: Claim, outcome: string, amount: number | null = null, note = 'Photos show it') =>
    made.decide({ outcome, note, amount, by: 'admin-1', at: AT });

  it('decides for the traveller with the claim’s amount, or a part of it, on a claim the traveller opened', () => {
    const whole = claim('traveller');
    expect(decide(whole, 'traveller').isSuccess()).toBe(true);
    expect(whole.status).toBe('decided');
    expect(whole.toSnapshot().decision).toMatchObject({ outcome: 'traveller', amount: 5000, by: 'admin-1' });
    expect(whole.pullDomainEvents().map(event => event.name)).toEqual(['ClaimDecidedEvent']);

    const part = claim('traveller');
    decide(part, 'traveller', 1200);
    expect(part.toSnapshot().decision?.amount).toBe(1200);
  });

  it('refuses an amount above the claim’s, and any amount where nothing moves', () => {
    expect(decide(claim('traveller'), 'traveller', 5001).error).toBeInstanceOf(InvalidDecidedAmount);
    expect(decide(claim('traveller'), 'rejected', 100).error).toBeInstanceOf(DecidedAmountNotAllowed);
    expect(decide(claim('host'), 'traveller', 100).error).toBeInstanceOf(DecidedAmountNotAllowed);
    const rejected = claim('host');
    expect(decide(rejected, 'rejected').isSuccess()).toBe(true);
    expect(rejected.toSnapshot().decision?.amount).toBeNull();
  });

  it('refuses an outcome it does not know and a note that is empty or too long', () => {
    expect(decide(claim(), 'nobody').error).toBeInstanceOf(InvalidDecisionOutcome);
    expect(decide(claim(), 'host', null, '').error).toBeInstanceOf(InvalidDecisionNote);
    expect(decide(claim(), 'host', null, 'x'.repeat(501)).error).toBeInstanceOf(InvalidDecisionNote);
  });

  it('is decided once, and a decided claim is no longer answered', () => {
    const made = claim('traveller');
    decide(made, 'host');
    expect(decide(made, 'traveller').error).toBeInstanceOf(ClaimAlreadyDecided);
    expect(made.answer({ text: 'Late', by: 'host-1', side: 'host', at: AT }).error).toBeInstanceOf(ClaimAlreadyDecided);
  });
});

describe('Claim: from storage', () => {
  it('is rebuilt as it was kept, and throws on an amount that is not one', () => {
    const snapshot = claim().toSnapshot();
    expect(Claim.fromSnapshot(snapshot).toSnapshot()).toEqual(snapshot);
    expect(() => Claim.fromSnapshot({ ...snapshot, amount: 0 })).toThrow('Corrupted claim');
  });
});
