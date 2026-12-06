import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { Rooms } from './Rooms';

const description = ListingDescription.create({
  title: 'A house by the sea',
  city: 'Châtelaillon-Plage',
  capacity: 6,
  nightlyPrice: 14000,
  cleaningFee: 5000,
  cancellationPolicy: 'moderate',
}).data as ListingDescription;
const host = { id: new Id('host-1'), managesOrganisation: false };

describe('Rooms', () => {
  it('keeps each count given, a whole number from 0 to 50, and leaves the others unsaid', () => {
    expect(Rooms.create({ bedrooms: 0, beds: 2 }).data?.value).toEqual({ bedrooms: 0, beds: 2, bathrooms: null });
    expect(Rooms.create({ bedrooms: 3, beds: 4, bathrooms: 2 }).data?.complete).toBe(true);
    expect(Rooms.unset().complete).toBe(false);
  });

  it('refuses a count that is not a whole number in range, naming the count', () => {
    for (const [field, value] of [
      ['bedrooms', -1],
      ['beds', 51],
      ['bathrooms', 1.5],
      ['beds', '2'],
    ] as const) {
      const refused = Rooms.create({ [field]: value });
      expect(refused.error).toMatchObject({ type: 'InvalidRoomCount', context: { field, value } });
      expect(refused.error?.message).toContain(field);
    }
  });

  it('is kept by a description that leaves a count out, and replaced count by count by one that gives it', () => {
    const listing = Listing.create({
      hostId: host.id,
      description,
      rooms: Rooms.create({ bedrooms: 3, beds: 4, bathrooms: 1 }).data,
    });
    expect(listing.describe(host, description, { rooms: Rooms.create({ bathrooms: 2 }).data }).isSuccess()).toBe(true);
    expect(listing.rooms.value).toEqual({ bedrooms: 3, beds: 4, bathrooms: 2 });
    expect(Listing.fromSnapshot(listing.toSnapshot()).rooms.value).toEqual({ bedrooms: 3, beds: 4, bathrooms: 2 });
  });

  it('lets a description write the text in the default language, keep it when left out, and refuse one too long', () => {
    const listing = Listing.create({ hostId: host.id, description });
    expect(listing.describe(host, description, { text: 'Une maison à 200 m de la plage.' }).isSuccess()).toBe(true);
    expect(listing.describe(host, description).isSuccess()).toBe(true);
    expect(listing.descriptionText).toBe('Une maison à 200 m de la plage.');
    expect(listing.describe(host, description, { text: 'x'.repeat(5001) }).error).toMatchObject({
      type: 'InvalidDescription',
    });
  });
});
