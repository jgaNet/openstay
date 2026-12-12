import { Id } from '@Architecture/Domain';

import { BookingMode } from './BookingMode';
import { CityRegistrationRule } from './CityRegistrationRule';
import { EventVenue } from './EventVenue';
import { FreeHosting } from './FreeHosting';
import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { EventVenueSetEvent } from './ListingEvents';

/**
 * A listing let as an event venue (the event-venues storm): the people it receives, those it sleeps, the events it takes from a closed
 * list and a deposit; always on request, never free, and asked a registration number only when it sleeps anyone.
 */
const description = ListingDescription.create({
  title: 'The village hall',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 40000,
  cleaningFee: 5000,
  cancellationPolicy: 'flexible',
}).data as ListingDescription;

const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const stranger = { id: new Id('someone-else'), managesOrganisation: false };
const at = new Date('2027-05-01T09:00:00.000Z');
const lisbon = CityRegistrationRule.create({ required: true, pattern: '[A-Z]{2}\\d{3}' }).data as CityRegistrationRule;
const venue = (raw: Partial<{ attendees: unknown; sleeps: unknown; eventTypes: unknown; deposit: unknown }> = {}) =>
  EventVenue.declare(
    { attendees: 120, sleeps: 0, eventTypes: ['wedding', 'birthday'], deposit: 100000, ...raw },
    'EUR',
  );

function drafted(): Listing {
  const listing = Listing.create({ hostId: host, description });
  listing.pullDomainEvents();
  return listing;
}

describe('EventVenue', () => {
  it('keeps the events in the list order, once each, and reads no sleeper and no deposit as 0', () => {
    const made = EventVenue.declare({ attendees: 50, eventTypes: ['other', 'wedding', 'wedding'] }, 'EUR');
    expect(made.data?.eventTypes).toEqual(['wedding', 'other']);
    expect(made.data?.sleeps).toBe(0);
    expect(made.data?.deposit).toBe(0);
  });

  it.each([
    [{ attendees: 0 }, 'InvalidAttendees'],
    [{ attendees: 10001 }, 'InvalidAttendees'],
    [{ sleeps: -1 }, 'InvalidSleepers'],
    [{ sleeps: 17 }, 'InvalidSleepers'],
    [{ eventTypes: ['rave'] }, 'UnknownEventType'],
    [{ eventTypes: [] }, 'NoEventTypeTaken'],
    [{ deposit: 300001 }, 'InvalidDeposit'],
    [{ deposit: -1 }, 'InvalidDeposit'],
  ])('refuses %p with %s', (raw, type) => {
    expect(venue(raw).error?.type).toBe(type);
  });

  it('caps a deposit at 3,000 of the currency, in its minor unit: 300,000 cents, 3,000 yen', () => {
    expect(EventVenue.declare({ attendees: 1, eventTypes: ['other'], deposit: 300000 }, 'EUR').isSuccess()).toBe(true);
    expect(EventVenue.declare({ attendees: 1, eventTypes: ['other'], deposit: 3001 }, 'JPY').error?.type).toBe(
      'InvalidDeposit',
    );
  });
});

describe('Listing let as an event venue', () => {
  it('is made a venue by its host: on request from then on, and records it', () => {
    const listing = drafted();

    expect(listing.setEventVenue(asHost, venue().data as EventVenue).isSuccess()).toBe(true);

    expect(listing.toSnapshot().bookingMode).toBe('request');
    expect(listing.toSnapshot().eventVenue).toEqual({
      attendees: 120,
      sleeps: 0,
      eventTypes: ['wedding', 'birthday'],
      deposit: 100000,
    });
    const [event] = listing.pullDomainEvents();
    expect(event).toBeInstanceOf(EventVenueSetEvent);
    expect((event as EventVenueSetEvent).payload).toEqual({
      listingId: listing.toSnapshot().id,
      venue: true,
      attendees: 120,
      sleeps: 0,
      eventTypes: ['wedding', 'birthday'],
      deposit: 100000,
    });
  });

  it('is made a home again, and a stranger changes nothing', () => {
    const listing = drafted();
    listing.setEventVenue(asHost, venue().data as EventVenue);

    expect(listing.setEventVenue(stranger, null).error?.type).toBe('NotYourListing');
    expect(listing.setEventVenue(asHost, null).isSuccess()).toBe(true);
    expect(listing.toSnapshot().eventVenue).toBeNull();
  });

  it('refuses an instant mode while it is a venue (VenueIsOnRequest)', () => {
    const listing = drafted();
    listing.setEventVenue(asHost, venue().data as EventVenue);

    expect(listing.setBookingMode(asHost, BookingMode.create('instant').data as BookingMode).error?.type).toBe(
      'VenueIsOnRequest',
    );
  });

  it('is never free: a free listing is not made a venue, nor a venue free (VenueIsNotFree)', () => {
    const venueFirst = drafted();
    venueFirst.setEventVenue(asHost, venue().data as EventVenue);
    expect(venueFirst.setFreeHosting(asHost, FreeHosting.create(3).data as FreeHosting).error?.type).toBe(
      'VenueIsNotFree',
    );

    const freeFirst = drafted();
    freeFirst.setFreeHosting(asHost, FreeHosting.create(3).data as FreeHosting);
    expect(freeFirst.setEventVenue(asHost, venue().data as EventVenue).error?.type).toBe('VenueIsNotFree');
  });

  it('is published without a registration number when it sleeps nobody, and asked one when it sleeps anyone', () => {
    const sleepsNobody = drafted();
    sleepsNobody.setEventVenue(asHost, venue().data as EventVenue);
    expect(sleepsNobody.publish(asHost, lisbon, at).isSuccess()).toBe(true);

    const sleepsSome = drafted();
    sleepsSome.setEventVenue(asHost, venue({ sleeps: 4 }).data as EventVenue);
    expect(sleepsSome.publish(asHost, lisbon, at).error?.type).toBe('RegistrationNumberRequired');
  });

  it('is rebuilt from its snapshot as it was', () => {
    const listing = drafted();
    listing.setEventVenue(asHost, venue({ sleeps: 3 }).data as EventVenue);

    const rebuilt = Listing.fromSnapshot(listing.toSnapshot());
    expect(rebuilt.eventVenue?.sleeps).toBe(3);
    expect(rebuilt.toSnapshot().eventVenue).toEqual(listing.toSnapshot().eventVenue);
  });
});
