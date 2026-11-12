import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

import { PostgresPaymentQueries } from './PostgresPaymentQueries';
import { PostgresPayments } from './PostgresPayments';
import { PostgresTransferProofFiles } from './PostgresTransferProofFiles';

const SENT = new Date('2026-11-01T10:00:00.000Z');
const DAY = 86_400_000;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);

describe('A booking payment as read, with its proof of transfer (feature 73)', () => {
  let database: PostgresDatabase;
  let payments: PostgresPayments;
  let files: PostgresTransferProofFiles;
  let now: Date;
  let queries: PostgresPaymentQueries;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    payments = new PostgresPayments(database);
    files = new PostgresTransferProofFiles(database);
    now = SENT;
    queries = new PostgresPaymentQueries(database, () => now, 7);
    await database.migrate();
  });

  afterEach(() => database.close());

  async function withProof(): Promise<string> {
    const created = Payment.due({
      bookingId: 'booking-1',
      travellerId: 'traveller-1',
      listingId: 'listing-1',
      amount: 20000,
      dueBy: '2026-11-02T10:00:00.000Z',
    });
    if (created.isFailure()) throw new Error('due');
    const payment = created.data;
    const proof = payment.sendTransferProof('traveller-1', { name: 'receipt.png', bytes: PNG }, SENT);
    if (proof.isFailure()) throw new Error('sent');
    await payments.save(payment);
    await files.put(proof.data.proofId, { type: proof.data.type, bytes: PNG });
    return proof.data.proofId;
  }

  it('reads null while no proof was sent', async () => {
    const created = Payment.due({
      bookingId: 'booking-2',
      travellerId: 'traveller-1',
      listingId: 'listing-1',
      amount: 20000,
      dueBy: '2026-11-02T10:00:00.000Z',
    });
    if (created.isFailure()) throw new Error('due');
    await payments.save(created.data);
    expect((await queries.findByBooking('booking-2'))?.transfer).toBeNull();
    expect(await queries.findTransferProofFile('booking-2')).toBeNull();
  });

  it('reads proof-sent, then unconfirmed once TRANSFER_CONFIRM_DAYS have passed on the clock, never verified', async () => {
    const proofId = await withProof();
    expect(await queries.findByBooking('booking-1')).toMatchObject({
      status: 'due',
      verified: false,
      transfer: {
        status: 'proof-sent',
        proof: { id: proofId, name: 'receipt.png', type: 'image/png', size: PNG.length },
        at: SENT.toISOString(),
      },
    });

    now = new Date(SENT.getTime() + 7 * DAY - 1);
    expect((await queries.findByBooking('booking-1'))?.transfer?.status).toBe('proof-sent');
    now = new Date(SENT.getTime() + 7 * DAY);
    expect((await queries.findByBooking('booking-1'))?.transfer?.status).toBe('unconfirmed');
  });

  it('keeps the bytes, byte for byte, with the type and the parties of the booking', async () => {
    await withProof();
    const file = await queries.findTransferProofFile('booking-1');
    expect(file).toMatchObject({ travellerId: 'traveller-1', listingId: 'listing-1', type: 'image/png' });
    expect(Array.from(file!.bytes)).toEqual(Array.from(PNG));
  });

  it('reads confirmed-by-host after the host side confirmed, the payment declared and not verified', async () => {
    await withProof();
    const payment = await payments.findByBooking('booking-1');
    payment!.confirmTransfer(new Date(SENT.getTime() + 9 * DAY));
    await payments.save(payment!);
    now = new Date(SENT.getTime() + 30 * DAY);
    expect(await queries.findByBooking('booking-1')).toMatchObject({
      status: 'declared',
      verified: false,
      transfer: { status: 'confirmed-by-host' },
    });
  });
});
