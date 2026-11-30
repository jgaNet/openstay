import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { PaymentInstructionsSource } from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';

import { GetPaymentInstructionsQueryHandler } from './GetPaymentInstructionsQueryHandler';

const NOW = new Date('2026-11-29T10:00:00.000Z');
const details = { iban: 'GB82WEST12345698765432', holder: 'Ana Host', changedAt: '2026-11-28T10:00:00.000Z' };

function source(overrides: Partial<PaymentInstructionsSource> = {}): PaymentInstructionsSource {
  return {
    bookingId: 'booking-1',
    travellerId: 'traveller-1',
    listingId: 'listing-1',
    payable: true,
    details,
    ...overrides,
  };
}

function handler(found: PaymentInstructionsSource | null, verified: string[]) {
  const asked: string[] = [];
  const instance = new GetPaymentInstructionsQueryHandler(
    { findViewByHost: async () => null, findInstructionsSource: async () => found },
    {
      isVerified: async (listingId: string) => {
        asked.push(listingId);
        return verified.includes(listingId);
      },
      hasVerifiedListing: async () => false,
    },
    () => NOW,
  );
  return { instance, asked };
}

const signedIn = (id: string) => ({ auth: { subjectId: id, role: Role.USER } }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

describe('GetPaymentInstructionsQueryHandler (ADR 72, the trusted direct transfer)', () => {
  it('answers the instructions to the traveller of a due booking whose listing is verified', async () => {
    const { instance, asked } = handler(source(), ['listing-1']);
    const result = await instance.handle({ bookingId: 'booking-1' }, signedIn('traveller-1'));

    expect(result.isSuccess()).toBe(true);
    expect(result.data).toEqual({ ...details, reference: 'booking-1', changedRecently: true, changedAt: undefined });
    expect(asked).toEqual(['listing-1']);
  });

  it('refuses DirectTransferNotOffered once the instructions exist, when the listing is not verified, and asks nothing else', async () => {
    const { instance } = handler(source(), []);
    const result = await instance.handle({ bookingId: 'booking-1' }, signedIn('traveller-1'));

    expect(result.isFailure()).toBe(true);
    expect(typeOf(result.error)).toBe('DirectTransferNotOffered');
  });

  it('refuses DirectTransferNotOffered a payment that kept no listing: nobody checked it', async () => {
    const { instance, asked } = handler(source({ listingId: null }), ['listing-1']);
    const result = await instance.handle({ bookingId: 'booking-1' }, signedIn('traveller-1'));

    expect(typeOf(result.error)).toBe('DirectTransferNotOffered');
    expect(asked).toEqual([]);
  });

  it('keeps the 404 cases before the rule: no payment, not the traveller, not payable, no details', async () => {
    for (const [found, caller] of [
      [null, 'traveller-1'],
      [source(), 'host-1'],
      [source({ payable: false }), 'traveller-1'],
      [source({ details: null }), 'traveller-1'],
    ] as [PaymentInstructionsSource | null, string][]) {
      const { instance, asked } = handler(found, []);
      const result = await instance.handle({ bookingId: 'booking-1' }, signedIn(caller));
      expect(typeOf(result.error)).toBe('NotFound');
      expect(asked).toEqual([]);
    }
  });

  it('refuses a caller who is not signed in before anything is read', async () => {
    const { instance, asked } = handler(source(), ['listing-1']);
    const result = await instance.handle({ bookingId: 'booking-1' }, { auth: {} } as unknown as ExecutionContext);
    expect(result.isFailure()).toBe(true);
    expect(asked).toEqual([]);
  });
});
