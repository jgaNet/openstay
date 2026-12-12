import { InvoiceSeller } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetails';

import { CANCELLATION_LINE, formatInvoiceNumber, Invoice, STAY_LINE } from './Invoice';
import { CreditNoteIssuedEvent, InvoiceAwaitingHostEvent, InvoiceIssuedEvent } from './InvoiceEvents';

const at = new Date('2026-12-12T10:00:00.000Z');
const seller: InvoiceSeller = {
  name: 'Camille Martin',
  address: '3 rue des Lilas, Paris',
  registrationNumber: null,
  vatNumber: null,
  vatMention: 'TVA non applicable',
};
const asked = {
  bookingId: 'bk_1',
  hostId: 'host_1',
  travellerId: 'tr_1',
  billedTo: { kind: 'company', name: 'Acme', address: '1 avenue X, Lyon', vatNumber: 'FR001' },
  stay: { checkIn: '2027-01-10', checkOut: '2027-01-12', guests: 2 },
  lines: [
    { label: 'Nights', amount: 20000 },
    { label: 'Cleaning fee', amount: 3000 },
  ],
  total: 23000,
  currency: 'EUR',
  seller: null,
  sequence: null,
  at,
};

describe('Invoice', () => {
  it('numbers a document with its year and its rank on four digits', () => {
    expect(formatInvoiceNumber({ year: 2026, number: 1 })).toBe('2026-0001');
    expect(formatInvoiceNumber({ year: 2027, number: 12345 })).toBe('2027-12345');
  });

  it('is issued at once when the host declared their details, and records InvoiceIssued', () => {
    const invoice = Invoice.askFor({ ...asked, seller, sequence: { year: 2026, number: 3 } }).data as Invoice;
    expect(invoice.toSnapshot()).toMatchObject({
      kind: 'invoice',
      status: 'issued',
      number: '2026-0003',
      issuedAt: at.toISOString(),
      seller,
      billedTo: { kind: 'company', name: 'Acme', address: '1 avenue X, Lyon', vatNumber: 'FR001' },
      total: 23000,
    });
    const events = invoice.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(InvoiceIssuedEvent);
    expect(events[0].payload).toEqual({
      invoiceId: invoice.id,
      bookingId: 'bk_1',
      hostId: 'host_1',
      travellerId: 'tr_1',
      number: '2026-0003',
      total: 23000,
      currency: 'EUR',
    });
  });

  it('waits for a host without details, records InvoiceAwaitingHost, and is issued once they declare them', () => {
    const invoice = Invoice.askFor(asked).data as Invoice;
    expect(invoice.toSnapshot()).toMatchObject({ status: 'awaiting-host', number: null, seller: null });
    expect(invoice.pullDomainEvents()[0]).toBeInstanceOf(InvoiceAwaitingHostEvent);

    invoice.issueWith(seller, { year: 2026, number: 1 }, at);
    expect(invoice.toSnapshot()).toMatchObject({ status: 'issued', number: '2026-0001', seller });
    expect(invoice.pullDomainEvents()[0]).toBeInstanceOf(InvoiceIssuedEvent);

    invoice.issueWith({ ...seller, name: 'Other' }, { year: 2026, number: 2 }, at);
    expect(invoice.toSnapshot()).toMatchObject({ number: '2026-0001', seller });
    expect(invoice.pullDomainEvents()).toEqual([]);
  });

  it.each([
    ['no addressee', null],
    ['an addressee that is neither a person nor a company', { kind: 'cat', name: 'A', address: 'B' }],
    ['an addressee without a name', { kind: 'person', name: '', address: 'B' }],
    ['an addressee without an address', { kind: 'person', name: 'A' }],
    ['a VAT number too long', { kind: 'company', name: 'A', address: 'B', vatNumber: 'x'.repeat(41) }],
  ])('refuses %s', (_, billedTo) => {
    const refused = Invoice.askFor({ ...asked, billedTo });
    expect(refused.isFailure()).toBe(true);
    expect(refused.error?.type).toBe('InvalidInvoiceAddressee');
  });

  it('credits an issued invoice for a refund at once, in the same sequence, and records CreditNoteIssued', () => {
    const invoice = Invoice.askFor({ ...asked, seller, sequence: { year: 2026, number: 3 } }).data as Invoice;
    const note = invoice.creditFor({ refundId: 'rf_1', amount: 5000, seller, sequence: { year: 2026, number: 4 }, at });
    expect(note.toSnapshot()).toMatchObject({
      kind: 'credit-note',
      status: 'issued',
      number: '2026-0004',
      creditedInvoiceId: invoice.id,
      refundId: 'rf_1',
      billedTo: invoice.toSnapshot().billedTo,
      lines: [{ label: 'Refund', amount: 5000 }],
      total: 5000,
    });
    const events = note.pullDomainEvents();
    expect(events[0]).toBeInstanceOf(CreditNoteIssuedEvent);
    expect(events[0].payload).toMatchObject({ creditedInvoiceId: invoice.id, number: '2026-0004', total: 5000 });
  });

  it('keeps a credit note waiting with its invoice, and issues it after', () => {
    const invoice = Invoice.askFor(asked).data as Invoice;
    const note = invoice.creditFor({ refundId: 'rf_1', amount: 5000, seller: null, sequence: null, at });
    expect(note.toSnapshot()).toMatchObject({ status: 'awaiting-host', number: null });
    expect(note.pullDomainEvents()).toEqual([]);

    note.issueNoteWith(seller, { year: 2026, number: 2 }, at);
    expect(note.toSnapshot()).toMatchObject({ status: 'issued', number: '2026-0002' });
    expect(note.pullDomainEvents()[0]).toBeInstanceOf(CreditNoteIssuedEvent);
  });

  describe('correcting its addressee', () => {
    const billedTo = { kind: 'person', name: 'Jeanne Dupont', address: '8 quai Y, Nantes' };
    const issuedInvoice = () => {
      const invoice = Invoice.askFor({ ...asked, seller, sequence: { year: 2026, number: 3 } }).data as Invoice;
      invoice.pullDomainEvents();
      return invoice;
    };
    const correction = {
      billedTo,
      remaining: 23000,
      seller,
      noteSequence: { year: 2026, number: 4 },
      invoiceSequence: { year: 2026, number: 5 },
      at,
    };

    it('cancels an issued invoice with a credit note and replaces it with a new one, addressed anew', () => {
      const invoice = issuedInvoice();
      const { note, replacement } = invoice.correctTo(correction).data as { note: Invoice; replacement: Invoice };

      expect(invoice.toSnapshot()).toMatchObject({
        number: '2026-0003',
        replacedBy: replacement.id,
        billedTo: asked.billedTo,
      });
      expect(invoice.pullDomainEvents()).toEqual([]);
      expect(note.toSnapshot()).toMatchObject({
        kind: 'credit-note',
        status: 'issued',
        number: '2026-0004',
        creditedInvoiceId: invoice.id,
        refundId: null,
        billedTo: asked.billedTo,
        lines: [{ label: CANCELLATION_LINE, amount: 23000 }],
        total: 23000,
      });
      expect(note.pullDomainEvents()[0]).toBeInstanceOf(CreditNoteIssuedEvent);
      expect(replacement.toSnapshot()).toMatchObject({
        kind: 'invoice',
        status: 'issued',
        number: '2026-0005',
        replacesInvoiceId: invoice.id,
        replacedBy: null,
        billedTo: { ...billedTo, vatNumber: null },
        lines: asked.lines,
        total: 23000,
      });
      expect(replacement.pullDomainEvents()[0]).toBeInstanceOf(InvoiceIssuedEvent);
    });

    it('replaces a partly credited invoice for what is left of it, on one line', () => {
      const { note, replacement } = issuedInvoice().correctTo({ ...correction, remaining: 8000 }).data as {
        note: Invoice;
        replacement: Invoice;
      };
      expect(note.toSnapshot()).toMatchObject({ total: 8000, lines: [{ label: CANCELLATION_LINE, amount: 8000 }] });
      expect(replacement.toSnapshot()).toMatchObject({ total: 8000, lines: [{ label: STAY_LINE, amount: 8000 }] });
    });

    it('refuses an invoice wholly credited, and an invalid addressee, changing nothing', () => {
      const invoice = issuedInvoice();
      expect(invoice.correctTo({ ...correction, remaining: 0 }).error?.type).toBe('InvoiceFullyCredited');
      expect(invoice.correctTo({ ...correction, billedTo: { kind: 'cat' } }).error?.type).toBe(
        'InvalidInvoiceAddressee',
      );
      expect(invoice.toSnapshot().replacedBy).toBeNull();
    });

    it('addresses anew an invoice that waits for its host, recording nothing, and never an issued one', () => {
      const waiting = Invoice.askFor(asked).data as Invoice;
      waiting.pullDomainEvents();
      expect(waiting.readdress(billedTo).isSuccess()).toBe(true);
      expect(waiting.toSnapshot()).toMatchObject({ status: 'awaiting-host', number: null, billedTo: { ...billedTo } });
      expect(waiting.pullDomainEvents()).toEqual([]);
      expect(waiting.readdress({ kind: 'person' }).error?.type).toBe('InvalidInvoiceAddressee');

      expect(() => issuedInvoice().readdress(billedTo)).toThrow();
    });
  });

  it('is rebuilt from storage without recording anything, and refuses an issued document without a number', () => {
    const snapshot = Invoice.askFor({ ...asked, seller, sequence: { year: 2026, number: 3 } }).data!.toSnapshot();
    const rebuilt = Invoice.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => Invoice.fromSnapshot({ ...snapshot, number: null })).toThrow();
  });
});
