import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { GetBankDetailsQueryHandler } from './GetBankDetailsQueryHandler';

const details = { iban: 'GB82WEST12345698765432', holder: 'Ana Host', changedAt: '2026-11-28T10:00:00.000Z' };

function handler(hasDetails: boolean, hostsWithVerifiedListing: string[]) {
  return new GetBankDetailsQueryHandler(
    { findViewByHost: async () => (hasDetails ? details : null), findInstructionsSource: async () => null },
    { isHost: async (id: string) => id.startsWith('host') },
    {
      isVerified: async () => false,
      hasVerifiedListing: async (hostId: string) => hostsWithVerifiedListing.includes(hostId),
    },
  );
}

const signedIn = (id: string) => ({ auth: { subjectId: id, role: Role.USER } }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

describe('GetBankDetailsQueryHandler (ADR 72, the trusted direct transfer)', () => {
  it('says the direct transfer is offered when at least one of the host listings is verified', async () => {
    const result = await handler(true, ['host-1']).handle(undefined, signedIn('host-1'));
    expect(result.isSuccess()).toBe(true);
    expect(result.data).toEqual({ ...details, directTransferOffered: true, directTransferReason: null });
  });

  it('says it is not offered, and why, when none is', async () => {
    const result = await handler(true, []).handle(undefined, signedIn('host-1'));
    expect(result.data).toEqual({
      ...details,
      directTransferOffered: false,
      directTransferReason: 'no-verified-listing',
    });
  });

  it('keeps the 404 while the host has no details, and the 403 to a caller who is not a host', async () => {
    expect(typeOf((await handler(false, ['host-1']).handle(undefined, signedIn('host-1'))).error)).toBe('NotFound');
    expect(typeOf((await handler(true, []).handle(undefined, signedIn('traveller-1'))).error)).toBe('NotAHost');
  });
});
