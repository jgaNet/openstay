import { ExecutionContext } from '@Architecture/Application';
import {
  RoomTypePriceSetIntegrationEvent,
  UnitAttachedIntegrationEvent,
  UnitDetachedIntegrationEvent,
  UnitsAddedIntegrationEvent,
  UnitsBlockedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import {
  RoomTypePriceSetEvent,
  UnitAttachedEvent,
  UnitDetachedEvent,
  UnitsAddedEvent,
  UnitsBlockedEvent,
} from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

import { RoomTypePriceSetHandler } from './RoomTypePriceSetHandler';
import { UnitAttachedHandler } from './UnitAttachedHandler';
import { UnitDetachedHandler } from './UnitDetachedHandler';
import { UnitsAddedHandler } from './UnitsAddedHandler';
import { UnitsBlockedHandler } from './UnitsBlockedHandler';

const AT = '2026-11-30T10:00:00.000Z';

/** A context without a unit of work: what a policy publishes goes to the bus once it has succeeded. */
function context() {
  const published: unknown[] = [];
  const ctx = {
    afterCommit: (callback: () => void) => callback(),
    eventBus: { publish: (event: unknown) => published.push(event) },
  } as unknown as ExecutionContext;
  return { ctx, published };
}

describe('the Hotels policies (the hotels storm)', () => {
  it('say the units added to Listings, with the ids they were born with and everything a listing is drafted from', async () => {
    const payload = {
      roomTypeId: 'type-1',
      establishmentId: 'est-1',
      organisationId: 'org-1',
      hostId: 'owner-1',
      addedBy: 'manager-1',
      unitIds: ['u1', 'u2'],
      title: 'Double',
      description: 'River view',
      capacity: 2,
      nightlyPrice: 9000,
      currency: 'EUR',
      city: 'Porto',
      country: 'PT',
      at: AT,
    };
    const { ctx, published } = context();
    expect((await new UnitsAddedHandler().execute(UnitsAddedEvent.set(payload), ctx)).isSuccess()).toBe(true);
    expect(published).toEqual([UnitsAddedIntegrationEvent.set(payload)]);
  });

  it('say a unit attached or detached to Listings, a type’s price to Pricing and the units blocked to Booking', async () => {
    const { ctx, published } = context();
    await new UnitAttachedHandler().execute(
      UnitAttachedEvent.set({ roomTypeId: 'type-1', listingId: 'flat-1', by: 'owner-1', at: AT }),
      ctx,
    );
    await new UnitDetachedHandler().execute(
      UnitDetachedEvent.set({ roomTypeId: 'type-1', listingId: 'flat-1', by: 'owner-1', at: AT }),
      ctx,
    );
    await new RoomTypePriceSetHandler().execute(
      RoomTypePriceSetEvent.set({
        roomTypeId: 'type-1',
        unitIds: ['u1'],
        nightlyPrice: 11000,
        currency: 'EUR',
        at: AT,
      }),
      ctx,
    );
    await new UnitsBlockedHandler().execute(
      UnitsBlockedEvent.set({
        roomTypeId: 'type-1',
        unitIds: ['u1'],
        from: '2027-03-01',
        to: '2027-03-02',
        by: 'owner-1',
        at: AT,
      }),
      ctx,
    );
    expect(published).toEqual([
      UnitAttachedIntegrationEvent.set({ roomTypeId: 'type-1', listingId: 'flat-1', at: AT }),
      UnitDetachedIntegrationEvent.set({ roomTypeId: 'type-1', listingId: 'flat-1', at: AT }),
      RoomTypePriceSetIntegrationEvent.set({
        roomTypeId: 'type-1',
        unitIds: ['u1'],
        nightlyPrice: 11000,
        currency: 'EUR',
        at: AT,
      }),
      UnitsBlockedIntegrationEvent.set({
        roomTypeId: 'type-1',
        unitIds: ['u1'],
        from: '2027-03-01',
        to: '2027-03-02',
        at: AT,
      }),
    ]);
  });
});
