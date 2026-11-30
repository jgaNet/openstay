import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

import { SendTransferProofCommandEvent } from './SendTransferProofCommandEvent';
import { SendTransferProofCommandHandler } from './SendTransferProofCommandHandler';

const NOW = new Date('2026-11-29T10:00:00.000Z');
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);

function due(listingId: string): Payment {
  const created = Payment.due({
    bookingId: 'booking-1',
    travellerId: 'traveller-1',
    listingId,
    hostId: 'host-1',
    checkIn: '2026-12-20',
    amount: 30000,
    dueBy: '2026-12-13T10:00:00.000Z',
  });
  if (created.isFailure()) throw new Error('the payment should be due');
  created.data.pullDomainEvents();
  return created.data;
}

function handler(payment: Payment | null, verified: string[]) {
  const saved: Payment[] = [];
  const kept: string[] = [];
  const instance = new SendTransferProofCommandHandler(
    { findByBooking: async () => payment, save: async (it: Payment) => (saved.push(it), Result.ok()) } as never,
    { put: async (proofId: string) => void kept.push(proofId), get: async () => null } as never,
    { isVerified: async (listingId: string) => verified.includes(listingId), hasVerifiedListing: async () => false },
    () => NOW,
  );
  return { instance, saved, kept };
}

const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const proof = (name = 'transfer.pdf') =>
  SendTransferProofCommandEvent.set({ bookingId: 'booking-1', name, bytes: PDF });
const typeOf = (error: unknown) => (error as { type?: string }).type;

describe('SendTransferProofCommandHandler (feature 73, the trusted direct transfer)', () => {
  it('keeps the proof and its bytes for the traveller of a due booking whose listing is verified', async () => {
    const { instance, saved, kept } = handler(due('listing-1'), ['listing-1']);
    const result = await instance.execute(proof(), context('traveller-1'));

    expect(result.isSuccess()).toBe(true);
    expect(result.data).toEqual({ id: expect.any(String), type: 'application/pdf', size: PDF.length });
    expect(saved).toHaveLength(1);
    expect(kept).toEqual([(result.data as { id: string }).id]);
  });

  it('refuses DirectTransferNotOffered when the listing is not verified, and keeps nothing', async () => {
    const { instance, saved, kept } = handler(due('listing-1'), []);
    const result = await instance.execute(proof(), context('traveller-1'));

    expect(typeOf(result.error)).toBe('DirectTransferNotOffered');
    expect(saved).toEqual([]);
    expect(kept).toEqual([]);
  });

  it('lets the payment refuse first: no payment, not the traveller, a file that is not a proof', async () => {
    expect(typeOf((await handler(null, []).instance.execute(proof(), context('traveller-1'))).error)).toBe(
      'PaymentNotDue',
    );
    expect(typeOf((await handler(due('listing-1'), []).instance.execute(proof(), context('host-1'))).error)).toBe(
      'NotTheTraveller',
    );
    expect(
      typeOf((await handler(due('listing-1'), []).instance.execute(proof(''), context('traveller-1'))).error),
    ).toBe('InvalidTransferProofName');
  });
});
