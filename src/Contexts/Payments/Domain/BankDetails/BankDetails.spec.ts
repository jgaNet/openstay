import { BankDetails } from './BankDetails';
import { isRecentChange } from './BankDetailsReadModels';
import { parseIban } from './Iban';

const GB = 'GB82WEST12345698765432';
const DE = 'DE89370400440532013000';
const T0 = new Date('2027-01-01T10:00:00.000Z');
const hours = (n: number) => new Date(T0.getTime() + n * 3_600_000);

describe('An IBAN', () => {
  it('is kept upper-case without spaces', () => {
    const iban = parseIban('gb82 west 1234 5698 7654 32');
    expect(iban.isSuccess() && iban.data).toBe(GB);
  });

  it.each([
    ['wrong check digits', 'GB82WEST12345698765433'],
    ['too short', 'GB82WEST1234'],
    ['too long', `GB82${'A'.repeat(31)}`],
    ['no country', '1282WEST12345698765432'],
    ['a symbol', 'GB82WEST1234569876543-'],
    ['empty', ''],
  ])('is refused when %s', (_, raw) => {
    const iban = parseIban(raw);
    expect(iban.isFailure() && iban.error.type).toBe('InvalidIban');
  });

  it('is refused when it is not a string', () => {
    expect(parseIban(12).isFailure()).toBe(true);
  });
});

describe('BankDetails', () => {
  it('are created with the instant the IBAN took its value and record BankDetailsSet', () => {
    const created = BankDetails.register({ hostId: 'h', iban: GB, holder: 'Ana' }, T0);
    expect(created.isSuccess()).toBe(true);
    if (created.isFailure()) return;
    expect(created.data.ibanChangedAt).toBe(T0.toISOString());
    expect(created.data.pullDomainEvents()).toHaveLength(1);
  });

  it.each(['', '   ', 'x'.repeat(101)])('refuse the holder %j', holder => {
    const created = BankDetails.register({ hostId: 'h', iban: GB, holder }, new Date());
    expect(created.isFailure() && created.error.type).toBe('InvalidHolder');
  });

  it('take a holder of 100 characters', () => {
    expect(BankDetails.register({ hostId: 'h', iban: GB, holder: 'x'.repeat(100) }, new Date()).isSuccess()).toBe(true);
  });

  it('keep the instant for the same IBAN with a new holder, and move it for another IBAN', () => {
    const created = BankDetails.register({ hostId: 'h', iban: GB, holder: 'Ana' }, T0);
    if (created.isFailure()) throw created.error;
    const details = created.data;

    expect(details.replace(GB.toLowerCase(), 'Ana B', hours(10)).isSuccess()).toBe(true);
    expect(details.holder).toBe('Ana B');
    expect(details.ibanChangedAt).toBe(T0.toISOString());

    expect(details.replace(DE, 'Ana B', hours(20)).isSuccess()).toBe(true);
    expect(details.ibanChangedAt).toBe(hours(20).toISOString());
  });

  it('stay as they were when the new IBAN is refused', () => {
    const created = BankDetails.register({ hostId: 'h', iban: GB, holder: 'Ana' }, T0);
    if (created.isFailure()) throw created.error;

    expect(created.data.replace('GB00', 'Bob', hours(1)).isFailure()).toBe(true);
    expect(created.data.iban).toBe(GB);
    expect(created.data.holder).toBe('Ana');
  });

  it('rebuild from a snapshot without recording, and throw on a corrupted one', () => {
    const created = BankDetails.register({ hostId: 'h', iban: GB, holder: 'Ana' }, T0);
    if (created.isFailure()) throw created.error;
    const snapshot = { ...created.data.toSnapshot(), version: 1 };

    expect(BankDetails.fromSnapshot(snapshot).pullDomainEvents()).toHaveLength(0);
    expect(() => BankDetails.fromSnapshot({ ...snapshot, iban: 'nope' })).toThrow();
  });
});

describe('A recent change', () => {
  it('is one that is less than 168 hours old', () => {
    expect(isRecentChange(T0.toISOString(), hours(167))).toBe(true);
    expect(isRecentChange(T0.toISOString(), hours(168))).toBe(false);
  });
});
