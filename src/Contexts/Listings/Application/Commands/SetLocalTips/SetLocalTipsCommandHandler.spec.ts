import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';

import { SetLocalTipsCommandEvent } from './SetLocalTipsCommandEvent';
import { SetLocalTipsCommandHandler } from './SetLocalTipsCommandHandler';

const TIPS = 'Market on Saturday morning, two streets down.';

function listing(): Listing {
  const made = Listing.create({
    hostId: new Id('host-1'),
    description: ListingDescription.create({
      title: 'A flat',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    }).data as ListingDescription,
  });
  made.pullDomainEvents();
  return made;
}

function handler(found: Listing | null) {
  const saved: Listing[] = [];
  const instance = new SetLocalTipsCommandHandler(
    { findById: async () => found, save: async (it: Listing) => (saved.push(it), Result.ok()) } as never,
    { permissionIn: async () => null } as never,
  );
  return { instance, saved };
}

const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;

describe('SetLocalTipsCommandHandler (feature local-tips)', () => {
  it('writes the host’s local tips on the listing and saves it', async () => {
    const found = listing();
    const { instance, saved } = handler(found);
    const result = await instance.execute(
      SetLocalTipsCommandEvent.set({ listingId: found._id.value, tips: TIPS }),
      context('host-1'),
    );

    expect(result.isSuccess()).toBe(true);
    expect(saved).toEqual([found]);
    expect(found.localTips?.text).toBe(TIPS);
  });

  it('refuses InvalidLocalTips for an empty text, and saves nothing', async () => {
    const { instance, saved } = handler(listing());
    const result = await instance.execute(
      SetLocalTipsCommandEvent.set({ listingId: 'listing-1', tips: '  ' }),
      context('host-1'),
    );

    expect((result.error as { type: string }).type).toBe('InvalidLocalTips');
    expect(saved).toEqual([]);
  });

  it('refuses a caller who is not the host side, and a listing that is not there', async () => {
    const stranger = await handler(listing()).instance.execute(
      SetLocalTipsCommandEvent.set({ listingId: 'listing-1', tips: TIPS }),
      context('someone-else'),
    );
    expect((stranger.error as { type: string }).type).toBe('NotYourListing');

    const missing = await handler(null).instance.execute(
      SetLocalTipsCommandEvent.set({ listingId: 'nope', tips: TIPS }),
      context('host-1'),
    );
    expect(missing.isFailure()).toBe(true);
    expect((missing.error as { type: string }).type).toBe('NotFound');
  });
});
