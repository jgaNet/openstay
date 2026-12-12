import { Deposit } from './Deposit';

const at = new Date('2027-06-11T09:00:00.000Z');
const asked = (amount = 50000) =>
  Deposit.requestDeposit({
    bookingId: 'bk-1',
    listingId: 'lst-1',
    travellerId: 'trv-1',
    hostId: 'hst-1',
    amount,
    currency: 'EUR',
    startsOn: '2027-06-12',
    endsOn: '2027-06-14',
  }).data as Deposit;
const names = (deposit: Deposit) => deposit.pullDomainEvents().map(e => e.constructor.name);
const held = () => {
  const deposit = asked();
  deposit.settleHold({ id: 'pi_1', amount: 50000, currency: 'EUR', reference: 'deposit:bk-1', status: 'held' }, at);
  deposit.pullDomainEvents();
  return deposit;
};

describe('An event venue deposit (the event-venues storm)', () => {
  it('is asked for the day before the event and released three days after it ends; none is asked for 0', () => {
    const deposit = asked();
    expect(deposit.toView()).toMatchObject({ status: 'requested', holdOn: '2027-06-11', releaseOn: '2027-06-17' });
    expect(names(deposit)).toEqual(['DepositRequestedEvent']);
    expect(Deposit.requestDeposit({ ...deposit.toSnapshot(), amount: 0 }).data).toBeNull();
  });

  it('is held when the provider holds it, and failed with its reason otherwise', () => {
    const deposit = asked();
    deposit.pullDomainEvents();
    deposit.settleHold(
      { id: '', amount: 50000, currency: 'EUR', reference: '', status: 'failed', reason: 'card_declined' },
      at,
    );
    expect(deposit.toView()).toMatchObject({ status: 'hold-failed', failure: 'card_declined' });
    expect(names(deposit)).toEqual(['DepositHoldFailedEvent']);
    expect(deposit.nextHoldKey).toBe('deposit:bk-1:hold:2');

    deposit.settleHold({ id: 'pi_2', amount: 50000, currency: 'EUR', reference: 'deposit:bk-1', status: 'held' }, at);
    expect(deposit.toView()).toMatchObject({ status: 'held', failure: null });
    expect(names(deposit)).toEqual(['DepositHeldEvent']);
  });

  it('is asked again only by its traveller, and only after a failed hold: NotTheDepositTraveller, DepositHoldNotFailed', () => {
    const deposit = asked();
    expect(deposit.checkRetryBy('someone')).toMatchObject({ error: { type: 'NotTheDepositTraveller' } });
    expect(deposit.checkRetryBy('trv-1')).toMatchObject({ error: { type: 'DepositHoldNotFailed' } });
    expect(deposit.waiveDeposit('hst-1', at)).toMatchObject({ error: { type: 'DepositHoldNotFailed' } });
  });

  it('is waived by the host side after a failed hold', () => {
    const deposit = asked();
    deposit.settleHold({ id: '', amount: 1, currency: 'EUR', reference: '', status: 'failed' }, at);
    deposit.pullDomainEvents();
    expect(deposit.waiveDeposit('hst-1', at).isSuccess()).toBe(true);
    expect(deposit.status).toBe('waived');
    expect(names(deposit)).toEqual(['DepositWaivedEvent']);
  });

  it('is due to release on its day, or when the provider hold ends with a damage claim still undecided', () => {
    const deposit = held();
    expect(deposit.dueToRelease('2027-06-16')).toBe(false);
    expect(deposit.dueToRelease('2027-06-17')).toBe(true);

    deposit.markDamageClaimed('clm-1');
    expect(names(deposit)).toEqual(['DepositClaimedEvent']);
    expect(deposit.dueToRelease('2027-06-17')).toBe(false);
    expect(deposit.dueToRelease('2027-06-18')).toBe(true);
  });

  it('gives what a damage took, never more than held, to the host; nothing taken lets all of it go', () => {
    const deposit = held();
    deposit.markDamageClaimed('clm-1');
    deposit.pullDomainEvents();
    deposit.settleDamage('other', 100, at);
    expect(deposit.status).toBe('held');
    deposit.settleDamage('clm-1', 90000, at);
    expect(deposit.toView()).toMatchObject({ status: 'captured', captured: 50000, claimed: true });
    expect(deposit.owedToHost).toBe(true);
    deposit.markPaidOut(at);
    expect(deposit.owedToHost).toBe(false);
    expect(names(deposit)).toEqual(['DepositCapturedEvent']);

    const free = held();
    free.markDamageClaimed('clm-2');
    free.pullDomainEvents();
    free.settleDamage('clm-2', 0, at);
    expect(free.status).toBe('released');
    expect(names(free)).toEqual(['DepositReleasedEvent']);
  });

  it('is rebuilt from its snapshot with nothing recorded', () => {
    const deposit = held();
    const rebuilt = Deposit.fromSnapshot(deposit.toSnapshot());
    expect(rebuilt.toView()).toEqual(deposit.toView());
    expect(names(rebuilt)).toEqual([]);
  });
});
