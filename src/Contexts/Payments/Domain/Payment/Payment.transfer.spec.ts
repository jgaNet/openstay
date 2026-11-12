import { Payment } from './Payment';
import { TransferProofFile } from './TransferProofFile';

const DUE = {
  bookingId: 'booking-1',
  travellerId: 'traveller-1',
  listingId: 'listing-1',
  hostId: 'host-1',
  checkIn: '2026-11-20',
  amount: 30000,
  dueBy: '2026-11-13T10:00:00.000Z',
};
const AT = new Date('2026-11-12T10:00:00.000Z');
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

function due(): Payment {
  const created = Payment.due(DUE);
  if (created.isFailure()) throw new Error('the payment should be due');
  created.data.pullDomainEvents();
  return created.data;
}

function sent(): Payment {
  const payment = due();
  const proof = payment.sendTransferProof('traveller-1', { name: 'transfer.pdf', bytes: PDF }, AT);
  if (proof.isFailure()) throw new Error('the proof should be sent');
  payment.pullDomainEvents();
  return payment;
}

const typeOf = (error: unknown) => (error as { type?: string }).type ?? (error as Error).constructor.name;

describe('A proof of transfer file (feature 73)', () => {
  it('reads the type from the first bytes, never from the name', () => {
    const png = TransferProofFile.create('scan.pdf', PNG);
    expect(png.isFailure()).toBe(false);
    if (!png.isFailure()) expect(png.data).toMatchObject({ name: 'scan.pdf', type: 'image/png', size: PNG.length });
    const jpeg = TransferProofFile.create('a', JPEG);
    if (!jpeg.isFailure()) expect(jpeg.data.type).toBe('image/jpeg');
    const pdf = TransferProofFile.create('a', PDF);
    if (!pdf.isFailure()) expect(pdf.data.type).toBe('application/pdf');
  });

  it('refuses another type, an empty or too large file, and a name of 0 or more than 255 characters', () => {
    expect(TransferProofFile.create('a.pdf', new Uint8Array([0x47, 0x49, 0x46])).isFailure()).toBe(true);
    expect(TransferProofFile.create('a.pdf', new Uint8Array([])).isFailure()).toBe(true);
    const big = new Uint8Array(TransferProofFile.MAX_BYTES + 1);
    big.set(PDF);
    expect(TransferProofFile.create('a.pdf', big).isFailure()).toBe(true);
    const max = new Uint8Array(TransferProofFile.MAX_BYTES);
    max.set(PDF);
    expect(TransferProofFile.create('a.pdf', max).isFailure()).toBe(false);
    expect(TransferProofFile.create('', PDF).isFailure()).toBe(true);
    expect(TransferProofFile.create('x'.repeat(255), PDF).isFailure()).toBe(false);
    expect(TransferProofFile.create('x'.repeat(256), PDF).isFailure()).toBe(true);
  });
});

describe('Payment: a proof of a direct transfer (feature 73)', () => {
  it('keeps the proof of the traveller of a due payment, still due, and records TransferProofSent', () => {
    const payment = due();
    const proof = payment.sendTransferProof('traveller-1', { name: 'transfer.pdf', bytes: PDF }, AT);

    expect(proof.isFailure()).toBe(false);
    expect(payment.status).toBe('due');
    expect(payment.transfer).toMatchObject({
      name: 'transfer.pdf',
      type: 'application/pdf',
      size: PDF.length,
      status: 'proof-sent',
      at: AT.toISOString(),
    });
    expect(payment.transferAwaitsHost).toBe(true);
    const events = payment.pullDomainEvents();
    expect(events.map(event => event.constructor.name)).toEqual(['TransferProofSentEvent']);
    expect(events[0].payload).toMatchObject({ bookingId: 'booking-1', sentAt: AT.toISOString() });
  });

  it('refuses someone else than the traveller, a second proof, a payment no longer due and a file of another type', () => {
    const payment = due();
    const other = payment.sendTransferProof('someone', { name: 'a.pdf', bytes: PDF }, AT);
    expect(other.isFailure() && typeOf(other.error)).toBe('NotTheTraveller');

    const second = sent().sendTransferProof('traveller-1', { name: 'b.pdf', bytes: PDF }, AT);
    expect(second.isFailure() && typeOf(second.error)).toBe('TransferProofAlreadySent');

    const declared = due();
    declared.declarePaid();
    const notDue = declared.sendTransferProof('traveller-1', { name: 'a.pdf', bytes: PDF }, AT);
    expect(notDue.isFailure() && typeOf(notDue.error)).toBe('PaymentNotDue');

    const lapsed = due();
    lapsed.lapse(AT);
    expect(lapsed.sendTransferProof('traveller-1', { name: 'a.pdf', bytes: PDF }, AT).isFailure()).toBe(true);

    const gif = due().sendTransferProof('traveller-1', { name: 'a.pdf', bytes: new Uint8Array([0x47, 0x49]) }, AT);
    expect(gif.isFailure() && typeOf(gif.error)).toBe('UnsupportedTransferProofType');
  });

  it('confirms: the payment is declared, never verified, and records PaymentDeclared then TransferConfirmed', () => {
    const payment = sent();
    expect(payment.confirmTransfer(AT).isFailure()).toBe(false);

    expect(payment.status).toBe('declared');
    expect(payment.transfer?.status).toBe('confirmed-by-host');
    expect(payment.transferAwaitsHost).toBe(false);
    expect(payment.pullDomainEvents().map(event => event.constructor.name)).toEqual([
      'PaymentDeclaredEvent',
      'TransferConfirmedEvent',
    ]);
  });

  it('contests with a reason of 1 to 500 characters: due again, and records TransferContested', () => {
    const payment = sent();
    const blank = payment.contestTransfer('  ', AT);
    expect(blank.isFailure() && typeOf(blank.error)).toBe('InvalidContestReason');
    expect(payment.contestTransfer('x'.repeat(501), AT).isFailure()).toBe(true);

    expect(payment.contestTransfer('No money arrived', AT).isFailure()).toBe(false);
    expect(payment.status).toBe('due');
    expect(payment.toSnapshot().dueBy).toBe(DUE.dueBy);
    expect(payment.transfer).toMatchObject({ status: 'contested', reason: 'No money arrived' });
    const events = payment.pullDomainEvents();
    expect(events.map(event => event.constructor.name)).toEqual(['TransferContestedEvent']);
    expect(events[0].payload).toMatchObject({ reason: 'No money arrived', contestedAt: AT.toISOString() });
  });

  it('refuses to confirm or contest a transfer that does not wait for the host side', () => {
    const none = due().confirmTransfer(AT);
    expect(none.isFailure() && typeOf(none.error)).toBe('TransferNotAwaitingHost');

    const confirmed = sent();
    confirmed.confirmTransfer(AT);
    expect(confirmed.contestTransfer('late', AT).isFailure()).toBe(true);
    expect(confirmed.confirmTransfer(AT).isFailure()).toBe(true);

    const contested = sent();
    contested.contestTransfer('no', AT);
    const again = contested.confirmTransfer(AT);
    expect(again.isFailure() && typeOf(again.error)).toBe('TransferNotAwaitingHost');
  });

  it('is not started through the provider while the proof waits for the host side', () => {
    const payment = sent();
    const started = payment.start({
      id: 'pay_1',
      amount: payment.amount,
      reference: 'booking-1',
      status: 'requires_payment',
      payUrl: 'https://provider.test/pay/pay_1',
    });
    expect(started.isFailure() && typeOf(started.error)).toBe('PaymentTransferAwaitingHost');
  });

  it('is rebuilt from its snapshot with its proof, recording nothing', () => {
    const payment = sent();
    const rebuilt = Payment.fromSnapshot(payment.toSnapshot());
    expect(rebuilt.transfer).toEqual(payment.transfer);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
