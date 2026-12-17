import { IPassportQueries } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportQueries';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

import { NotificationSubjects } from './NotificationSubjects';

const bookings = {
  findView: async (id: string) =>
    id === 'b1' ? { id, listingId: 'l1', hostId: 'host-1', travellerId: 'traveller-1' } : null,
} as unknown as IBookingQueries;
const languages: string[] = [];
const listings = {
  findView: async (id: string, language: string) => {
    languages.push(language);
    if (id === 'l1')
      return {
        id,
        title: language === 'fr' ? 'Cabane du port' : 'Harbour hut',
        photos: [{ url: 'https://img.test/cover.jpg' }, { url: 'https://img.test/2.jpg' }],
      };
    if (id === 'l2') return { id, title: 'Studio', photos: [] };
    return null;
  },
} as unknown as IListingQueries;
const passports = {
  findByAccount: async (id: string) =>
    ({
      'traveller-1': { firstName: 'marie', lastName: 'dupont' },
      'host-1': { firstName: 'Jo', lastName: '' },
    })[id] ?? null,
} as unknown as IPassportQueries;

const subjects = new NotificationSubjects(bookings, listings, passports);

describe('NotificationSubjects (ADR 166)', () => {
  it('answers a booking with its listing, cover first, and its other side for the reader', async () => {
    expect(await subjects.ofBooking('b1', 'host-1', 'fr')).toEqual({
      listing: { id: 'l1', title: 'Cabane du port', photo: 'https://img.test/cover.jpg' },
      person: { name: 'marie D.', role: 'traveller' },
    });
    expect(await subjects.ofBooking('b1', 'traveller-1', 'en')).toEqual({
      listing: { id: 'l1', title: 'Harbour hut', photo: 'https://img.test/cover.jpg' },
      person: { name: 'Jo', role: 'host' },
    });
    expect(languages).toEqual(['fr', 'en']);
  });

  it('names nobody to a reader who is neither side, nor a side with no name, and nothing for what is no longer read', async () => {
    expect((await subjects.ofBooking('b1', 'someone-else', 'en'))?.person).toBeNull();
    const nameless = new NotificationSubjects(bookings, listings, {
      findByAccount: async () => ({ firstName: '  ', lastName: 'X' }),
    } as unknown as IPassportQueries);
    expect((await nameless.ofBooking('b1', 'host-1', 'en'))?.person).toBeNull();
    expect(await subjects.ofBooking('gone', 'host-1', 'en')).toBeNull();
    expect(await subjects.ofListing('l2', 'en')).toEqual({ id: 'l2', title: 'Studio', photo: null });
    expect(await subjects.ofListing('gone', 'en')).toBeNull();
  });
});
