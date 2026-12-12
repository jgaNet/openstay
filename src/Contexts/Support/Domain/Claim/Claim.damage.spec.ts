import { Claim } from './Claim';

const at = new Date('2027-06-15T10:00:00.000Z');
const input = (over: Partial<Parameters<typeof Claim.openForDamage>[0]> = {}) => ({
  bookingId: 'bk-1',
  openedById: 'hst-1',
  amount: 20000,
  description: 'A broken table',
  deposit: { amount: 50000, held: true, releaseOn: '2027-06-17' },
  alreadyUndecided: false,
  today: '2027-06-15',
  at,
  ...over,
});

describe("A host's damage claim against a venue's deposit (the event-venues storm)", () => {
  it('is opened by the host side against a deposit held, and records that it was opened as a damage', () => {
    const claim = Claim.openForDamage(input()).data as Claim;
    expect(claim.kind).toBe('damage');
    expect(claim.toSnapshot()).toMatchObject({ kind: 'damage', openedBy: 'host', amount: 20000 });
    const events = claim.pullDomainEvents();
    expect(events.map(e => e.constructor.name)).toEqual(['ClaimOpenedEvent']);
    expect(events[0].payload).toMatchObject({ kind: 'damage', openedBy: 'host' });
  });

  it('is refused with no deposit held, after the release, above the deposit, or with a claim undecided', () => {
    expect(Claim.openForDamage(input({ deposit: null })).error?.type).toBe('NoDepositHeld');
    expect(
      Claim.openForDamage(input({ deposit: { amount: 50000, held: false, releaseOn: '2027-06-17' } })).error?.type,
    ).toBe('NoDepositHeld');
    expect(Claim.openForDamage(input({ today: '2027-06-17' })).error?.type).toBe('DamageClaimTooLate');
    expect(Claim.openForDamage(input({ amount: 50001 })).error?.type).toBe('DamageAboveDeposit');
    expect(Claim.openForDamage(input({ alreadyUndecided: true })).error?.type).toBe('ClaimAlreadyOpen');
  });

  it('is decided for the host with an amount up to the claim, and for the traveller with none', () => {
    const forHost = Claim.openForDamage(input()).data as Claim;
    forHost.pullDomainEvents();
    expect(forHost.decide({ outcome: 'host', note: 'Seen', amount: 15000, by: 'adm', at }).isSuccess()).toBe(true);
    expect(forHost.pullDomainEvents()[0].payload).toMatchObject({ kind: 'damage', outcome: 'host', amount: 15000 });

    const whole = Claim.openForDamage(input()).data as Claim;
    whole.decide({ outcome: 'host', note: 'Seen', amount: null, by: 'adm', at });
    expect(whole.toSnapshot().decision?.amount).toBe(20000);

    const above = Claim.openForDamage(input()).data as Claim;
    expect(above.decide({ outcome: 'host', note: 'Seen', amount: 20001, by: 'adm', at }).error?.type).toBe(
      'InvalidDecidedAmount',
    );

    const forTraveller = Claim.openForDamage(input()).data as Claim;
    expect(forTraveller.decide({ outcome: 'traveller', note: 'No', amount: 100, by: 'adm', at }).error?.type).toBe(
      'DecidedAmountNotAllowed',
    );
  });

  it('a claim kept before damages were claimed reads as a claim on a stay', () => {
    const claim = Claim.openForDamage(input()).data as Claim;
    const old: Partial<ReturnType<Claim['toSnapshot']>> = { ...claim.toSnapshot() };
    delete old.kind;
    expect(Claim.fromSnapshot(old as ReturnType<Claim['toSnapshot']>).kind).toBe('stay');
  });
});
