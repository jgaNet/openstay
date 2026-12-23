import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { inTransaction, oneAfterTheOther } from '@Architecture/Infrastructure/Postgres/races.testing';

import { Invoice } from '@Contexts/Payments/Domain/Invoice/Invoice';
import { InvoicingDetails } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetails';

import { PostgresInvoices } from './PostgresInvoices';
import { PostgresInvoicingDetails } from './PostgresInvoicingDetails';
import { PostgresPaymentQueries } from './PostgresPaymentQueries';
import { PostgresPayments } from './PostgresPayments';

/**
 * The invoicing rules the global write lock alone held (ADR 214, I6 to I8, I10), held with locks on resources (ADR 217): a stay's
 * invoice, a host's invoicing and a booking's payment are decided by one transaction at a time.
 */
const at = new Date('2026-12-12T10:00:00.000Z');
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

describe('The locks of the invoices (ADR 217)', () => {
  let database: PostgresDatabase;
  let invoices: PostgresInvoices;
  let details: PostgresInvoicingDetails;

  beforeEach(async () => {
    database = await openEphemeralDatabase({ writeLocks: 'resources' });
    invoices = new PostgresInvoices(database);
    details = new PostgresInvoicingDetails(database);
    new PostgresPayments(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  it('I6, I7: a correction and a refund’s credit note read a stay’s invoice one after the other, the second at what the first stored', async () => {
    await inTransaction(database, () => invoices.save(Invoice.askFor(asked('bk_1')).data!));
    const readdress = async () => {
      const invoice = (await invoices.findInvoiceByBooking('bk_1'))!;
      invoice.readdress({ kind: 'company', name: 'Acme', address: '1 avenue X' });
      await invoices.save(invoice);
    };

    const { waited, answer } = await oneAfterTheOther(database, readdress, () => invoices.findInvoiceByBooking('bk_1'));

    expect(waited).toBe(true);
    expect(answer!.toSnapshot().billedTo).toMatchObject({ name: 'Acme' });
  });

  it('leaves the invoices of two stays to two transactions side by side', async () => {
    const first = () => invoices.findInvoiceByBooking('bk_none');

    expect((await oneAfterTheOther(database, first, () => invoices.findInvoiceByBooking('bk_other'))).waited).toBe(
      false,
    );
  });

  it('I8: the invoices awaiting a host’s details wait for the details being declared, and the reverse', async () => {
    const declare = async () => {
      const declared = InvoicingDetails.declareFor('host_1', { name: 'Camille', address: 'Paris' }, at).data!;
      await details.save(declared);
    };

    expect((await oneAfterTheOther(database, declare, () => invoices.findAwaitingByHost('host_1'))).waited).toBe(true);
    expect(
      (
        await oneAfterTheOther(
          database,
          () => invoices.findAwaitingByHost('host_1'),
          () => details.findByHost('host_1'),
        )
      ).waited,
    ).toBe(true);
  });

  it('I8: a refund’s note on an awaiting invoice waits for its host’s details being declared', async () => {
    await inTransaction(database, () => invoices.save(Invoice.askFor(asked('bk_2')).data!));

    const { waited } = await oneAfterTheOther(
      database,
      () => details.findByHost('host_1'),
      () => invoices.findInvoiceByBooking('bk_2'),
    );

    expect(waited).toBe(true);
  });

  it('I10: a change of a booking’s dates reads its payment after a payment that is starting, and the reverse', async () => {
    const payments = new PostgresPayments(database);
    const queries = new PostgresPaymentQueries(database, () => at, 7);

    expect(
      (
        await oneAfterTheOther(
          database,
          () => payments.findByBooking('bk_3'),
          () => queries.findByBooking('bk_3'),
        )
      ).waited,
    ).toBe(true);
    expect(
      (
        await oneAfterTheOther(
          database,
          () => queries.findByBooking('bk_3'),
          () => payments.findByBooking('bk_3'),
        )
      ).waited,
    ).toBe(true);
  });

  it('takes no lock where a screen reads, outside a transaction', async () => {
    const queries = new PostgresPaymentQueries(database, () => at, 7);
    const held = oneAfterTheOther(
      database,
      () => new PostgresPayments(database).findByBooking('bk_4'),
      async () => undefined,
    );
    await expect(queries.findByBooking('bk_4')).resolves.toBeNull();
    await held;
  });
});
