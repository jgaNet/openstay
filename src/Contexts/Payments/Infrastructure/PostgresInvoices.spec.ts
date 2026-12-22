import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Invoice } from '@Contexts/Payments/Domain/Invoice/Invoice';
import { InvoicingDetails } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetails';

import { PostgresInvoiceNumbers } from './PostgresInvoiceNumbers';
import { PostgresInvoices } from './PostgresInvoices';
import { PostgresInvoicingDetails } from './PostgresInvoicingDetails';

const at = new Date('2026-12-12T10:00:00.000Z');
const seller = {
  name: 'Camille Martin',
  address: '3 rue des Lilas',
  registrationNumber: null,
  vatNumber: null,
  vatMention: 'TVA non applicable',
};
const asked = (bookingId: string) => ({
  bookingId,
  hostId: 'host_1',
  travellerId: 'tr_1',
  billedTo: { kind: 'person', name: 'Alex', address: '1 rue X' },
  stay: { checkIn: '2027-01-10', checkOut: '2027-01-12', guests: 2 },
  lines: [{ label: 'Nights', amount: 20000 }],
  total: 20000,
  currency: 'EUR',
  seller: null,
  sequence: null,
  at,
});

describe('PostgresInvoices', () => {
  let database: PostgresDatabase;
  let invoices: PostgresInvoices;
  let numbers: PostgresInvoiceNumbers;
  let details: PostgresInvoicingDetails;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    invoices = new PostgresInvoices(database);
    numbers = new PostgresInvoiceNumbers(database);
    details = new PostgresInvoicingDetails(database);
    await database.migrate();
  });

  afterEach(() => database.close());

  it('numbers each host and year on its own, and gives a rolled-back number back', async () => {
    await database.exclusive(async () => {
      const transaction1 = await database.transaction();
      await transaction1.within(async () => {
        expect(await numbers.take('host_1', 2026)).toBe(1);
      });
      await transaction1.rollback();
      const transaction2 = await database.transaction();
      await transaction2.within(async () => {
        expect(await numbers.take('host_1', 2026)).toBe(1);
        expect(await numbers.take('host_1', 2026)).toBe(2);
        expect(await numbers.take('host_2', 2026)).toBe(1);
        expect(await numbers.take('host_1', 2027)).toBe(1);
      });
      await transaction2.commit();
    });
  });

  it('keeps one invoice per stay, issues one that waited, and reads it with its credit notes', async () => {
    const invoice = Invoice.askFor(asked('bk_1')).data as Invoice;
    expect((await invoices.save(invoice)).isSuccess()).toBe(true);
    expect((await invoices.save(Invoice.askFor(asked('bk_1')).data as Invoice)).isFailure()).toBe(true);

    const awaiting = await invoices.findAwaitingByHost('host_1');
    expect(awaiting.map(each => each.id)).toEqual([invoice.id]);
    awaiting[0].issueWith(seller, { year: 2026, number: 1 }, at);
    expect((await invoices.save(awaiting[0])).isSuccess()).toBe(true);
    expect((await invoices.save(awaiting[0])).isFailure()).toBe(true);

    const waiting = Invoice.askFor(asked('bk_3')).data as Invoice;
    await invoices.save(waiting);
    const readdressed = (await invoices.findInvoiceByBooking('bk_3'))!;
    readdressed.readdress({ kind: 'company', name: 'Acme', address: '1 avenue X' });
    expect((await invoices.save(readdressed)).isSuccess()).toBe(true);
    expect((await invoices.findInvoiceByBooking('bk_3'))!.toSnapshot().billedTo).toMatchObject({ name: 'Acme' });

    const issued = (await invoices.findInvoiceByBooking('bk_1'))!;
    const note = issued.creditFor({ refundId: 'rf_1', amount: 500, seller, sequence: { year: 2026, number: 2 }, at });
    expect((await invoices.save(note)).isSuccess()).toBe(true);

    const view = await invoices.findByBooking('bk_1');
    expect(view).toMatchObject({
      number: '2026-0001',
      status: 'issued',
      seller,
      hostId: 'host_1',
      travellerId: 'tr_1',
      creditNotes: [{ kind: 'credit-note', number: '2026-0002', creditedNumber: '2026-0001', total: 500 }],
    });
    expect((await invoices.findIssuedByHost('host_1')).map(each => each.number)).toEqual(['2026-0002', '2026-0001']);
    expect(await invoices.findByBooking('bk_2')).toBeNull();
  });

  it('keeps a replaced invoice beside the one that replaced it, and reads the stay as it stands', async () => {
    const invoice = Invoice.askFor({ ...asked('bk_1'), seller, sequence: { year: 2026, number: 1 } }).data as Invoice;
    await invoices.save(invoice);
    const refund = invoice.creditFor({
      refundId: 'rf_1',
      amount: 5000,
      seller,
      sequence: { year: 2026, number: 2 },
      at,
    });
    await invoices.save(refund);
    expect(await invoices.creditedTotalOf(invoice.id)).toBe(5000);

    const read = (await invoices.findInvoiceByBooking('bk_1'))!;
    const { note, replacement } = read.correctTo({
      billedTo: { kind: 'company', name: 'Acme', address: '1 avenue X' },
      remaining: 15000,
      seller,
      noteSequence: { year: 2026, number: 3 },
      invoiceSequence: { year: 2026, number: 4 },
      at,
    }).data!;
    for (const document of [read, replacement, note]) expect((await invoices.save(document)).isSuccess()).toBe(true);

    expect((await invoices.findInvoiceByBooking('bk_1'))!.id).toBe(replacement.id);
    expect(await invoices.creditedTotalOf(replacement.id)).toBe(0);
    expect(await invoices.findByBooking('bk_1')).toMatchObject({
      number: '2026-0004',
      replacesNumber: '2026-0001',
      replacedByNumber: null,
      billedTo: { kind: 'company', name: 'Acme' },
      total: 15000,
      creditNotes: [
        { number: '2026-0002', creditedNumber: '2026-0001', total: 5000 },
        { number: '2026-0003', creditedNumber: '2026-0001', total: 15000 },
      ],
      replaced: [{ number: '2026-0001', replacedByNumber: '2026-0004', billedTo: { kind: 'person', name: 'Alex' } }],
    });
  });

  it("keeps a host's invoicing details at their version", async () => {
    expect(await details.findViewByHost('host_1')).toBeNull();
    const declared = InvoicingDetails.declareFor('host_1', { name: 'Camille', address: 'Paris' }, at).data!;
    expect((await details.save(declared)).isSuccess()).toBe(true);
    const read = (await details.findByHost('host_1'))!;
    read.amend({ name: 'Camille Martin', address: 'Paris' }, at);
    expect((await details.save(read)).isSuccess()).toBe(true);
    expect((await details.save(read)).isFailure()).toBe(true);
    expect(await details.findViewByHost('host_1')).toMatchObject({ declared: true, name: 'Camille Martin' });
  });
});
