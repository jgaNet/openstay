import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import {
  ChannelAvailabilityReceivedIntegrationEvent,
  EstablishmentDisconnectedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { NightState } from '@Contexts/Hotels/Domain/Nights';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import { InMemoryRoomTypes } from '@Contexts/Hotels/Infrastructure/InMemoryHotelRepositories';

import { ChannelAvailabilityReceivedIntegrationEventHandler } from './ChannelAvailabilityReceivedIntegrationEventHandler';
import { EstablishmentDisconnectedIntegrationEventHandler } from './EstablishmentDisconnectedIntegrationEventHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');
const owner = { id: new Id('owner-1'), permission: 'owner' as const };

function context() {
  const published: { name: string; payload: unknown }[] = [];
  const ctx = {
    afterCommit: (callback: () => void) => callback(),
    eventBus: { publish: (event: { name: string; payload: unknown }) => published.push(event) },
  } as unknown as ExecutionContext;
  return { ctx, published };
}

async function hotel() {
  const roomTypes = new InMemoryRoomTypes();
  const roomType = RoomType.addType({
    establishment: {
      id: 'est-1',
      organisationId: 'org-1',
      hostId: 'owner-1',
      city: 'Porto',
      country: 'PT',
      currency: 'EUR',
    },
    by: owner,
    details: { name: 'Double', description: '', capacity: 2 },
    nightlyPrice: 9000,
    at: NOW,
  }).data as RoomType;
  roomType.addUnits(owner, 2, null, NOW);
  roomType.pullDomainEvents();
  await roomTypes.save(roomType);
  return { roomTypes, roomTypeId: roomType._id.value, unitIds: roomType.unitIds };
}

const free: IUnitNights = {
  statesOf: async (unitIds, list) => new Map(unitIds.map(unitId => [unitId, list.map((): NightState => 'free')])),
};

describe('The channel manager’s rooms in Hotels (Distribution → Hotels, the hotel-distribution storm)', () => {
  it('closes as many units as are not free, says which, and opens them all when the establishment is disconnected', async () => {
    const { roomTypes, roomTypeId, unitIds } = await hotel();
    const handler = new ChannelAvailabilityReceivedIntegrationEventHandler(roomTypes, free, () => NOW);
    const received = ChannelAvailabilityReceivedIntegrationEvent.set({
      connectionId: 'conn-1',
      establishmentId: 'est-1',
      roomTypeId,
      nights: [{ date: '2027-03-02', rooms: 1 }],
      at: NOW.toISOString(),
    });

    const first = context();
    expect((await handler.execute(received, first.ctx)).isSuccess()).toBe(true);
    expect(first.published.map(each => [each.name, (each.payload as { units: unknown }).units])).toEqual([
      ['UnitsClosedByChannelEvent', [{ unitId: unitIds[1], nights: ['2027-03-02'] }]],
    ]);

    const elsewhere = context();
    await handler.execute(
      ChannelAvailabilityReceivedIntegrationEvent.set({ ...received.payload, establishmentId: 'est-2' }),
      elsewhere.ctx,
    );
    expect(elsewhere.published).toEqual([]);

    const disconnected = context();
    await new EstablishmentDisconnectedIntegrationEventHandler(roomTypes, () => NOW).execute(
      EstablishmentDisconnectedIntegrationEvent.set({
        connectionId: 'conn-1',
        establishmentId: 'est-1',
        at: NOW.toISOString(),
      }),
      disconnected.ctx,
    );
    expect(disconnected.published.map(each => [each.name, (each.payload as { units: unknown }).units])).toEqual([
      ['UnitsOpenedByChannelEvent', [{ unitId: unitIds[1], nights: ['2027-03-02'] }]],
    ]);
  });
});
