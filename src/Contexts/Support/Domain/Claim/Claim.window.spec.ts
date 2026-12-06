import { Claim } from './Claim';
import { ClaimWindowClosed, StayDidNotTakePlace } from './ClaimExceptions';
import { isInClaimWindow } from './ClaimRules';

const input = (today: string, begun = true) => ({
  bookingId: 'booking-1',
  openedBy: 'traveller' as const,
  openedById: 'traveller-1',
  amount: 5000,
  description: 'The door code does not work',
  checkIn: '2027-03-02',
  checkOut: '2027-03-05',
  begun,
  alreadyUndecided: false,
  today,
  at: new Date(`${today}T16:00:00Z`),
});

describe('A claim is opened from the check-in day, up to 14 days after the check-out (feature arrival-held-payout)', () => {
  it('opens on the check-in day, during the stay, and up to 14 days after it', () => {
    expect(isInClaimWindow('2027-03-02', '2027-03-05', '2027-03-01')).toBe(false);
    expect(isInClaimWindow('2027-03-02', '2027-03-05', '2027-03-02')).toBe(true);
    expect(isInClaimWindow('2027-03-02', '2027-03-05', '2027-03-04')).toBe(true);
    expect(isInClaimWindow('2027-03-02', '2027-03-05', '2027-03-19')).toBe(true);
    expect(isInClaimWindow('2027-03-02', '2027-03-05', '2027-03-20')).toBe(false);
  });

  it('is opened at the arrival, and refused before the check-in day or on a stay that has not begun', () => {
    expect(Claim.open(input('2027-03-02')).isSuccess()).toBe(true);
    expect(Claim.open(input('2027-03-01')).error).toBeInstanceOf(ClaimWindowClosed);
    expect(Claim.open(input('2027-03-02', false)).error).toBeInstanceOf(StayDidNotTakePlace);
  });
});
