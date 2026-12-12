import { DEFAULT_VAT_MENTION, InvoicingDetails } from './InvoicingDetails';
import { InvoicingDetailsDeclaredEvent } from './InvoicingDetailsEvents';

const at = new Date('2026-12-12T10:00:00.000Z');
const given = { name: 'Camille Martin', address: '3 rue des Lilas\n75011 Paris' };

describe('InvoicingDetails', () => {
  it('is declared with a name and an address, VAT not applicable by default, and records InvoicingDetailsDeclared', () => {
    const details = InvoicingDetails.declareFor('host_1', given, at).data as InvoicingDetails;
    expect(details.seller).toEqual({
      name: 'Camille Martin',
      address: '3 rue des Lilas\n75011 Paris',
      registrationNumber: null,
      vatNumber: null,
      vatMention: DEFAULT_VAT_MENTION,
    });
    const events = details.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(InvoicingDetailsDeclaredEvent);
    expect(events[0].payload).toEqual({ invoicingDetailsId: details.toSnapshot().id, hostId: 'host_1' });
  });

  it('keeps a registration number, a VAT number and the mention the host chose', () => {
    const details = InvoicingDetails.declareFor(
      'host_1',
      { ...given, registrationNumber: '123 456 789 00012', vatNumber: 'FR12345678901', vatMention: 'TVA incluse' },
      at,
    ).data as InvoicingDetails;
    expect(details.seller).toMatchObject({
      registrationNumber: '123 456 789 00012',
      vatNumber: 'FR12345678901',
      vatMention: 'TVA incluse',
    });
  });

  it.each([
    ['no name', { name: '  ' }],
    ['a name too long', { name: 'x'.repeat(121) }],
    ['no address', { address: undefined }],
    ['a VAT mention too long', { vatMention: 'x'.repeat(201) }],
    ['a VAT number that is not text', { vatNumber: 12 }],
  ])('refuses %s, and records nothing', (_, override) => {
    const declared = InvoicingDetails.declareFor('host_1', { ...given, ...override }, at);
    expect(declared.isFailure()).toBe(true);
    expect(declared.error?.type).toBe('InvalidInvoicingDetails');
  });

  it('is amended, and says so again', () => {
    const details = InvoicingDetails.declareFor('host_1', given, at).data as InvoicingDetails;
    details.pullDomainEvents();
    expect(details.amend({ ...given, name: 'Martin SARL' }, at).isSuccess()).toBe(true);
    expect(details.seller.name).toBe('Martin SARL');
    expect(details.pullDomainEvents()[0]).toBeInstanceOf(InvoicingDetailsDeclaredEvent);
  });

  it('is rebuilt from storage without recording anything, and refuses corrupted storage', () => {
    const snapshot = InvoicingDetails.declareFor('host_1', given, at).data!.toSnapshot();
    const rebuilt = InvoicingDetails.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => InvoicingDetails.fromSnapshot({ ...snapshot, name: '' })).toThrow();
  });
});
