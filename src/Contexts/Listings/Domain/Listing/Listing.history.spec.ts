import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { ReinstatementNote } from './ReinstatementNote';
import { CityRegistrationRule } from './CityRegistrationRule';
import { BookingMode } from './BookingMode';
import { NotYourListing } from './ListingExceptions';

const description = ListingDescription.create({
  title: 'A flat by the harbour',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
}).data as ListingDescription;

const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const at = new Date('2026-12-17T10:00:00Z');

describe('A listing keeps what changed, and who changed it, for its history (ADR 167)', () => {
  it('tells its drafting and what its host did, with the host as the author and the details a reader understands', () => {
    const listing = Listing.create({ hostId: host, description });
    listing.setBookingMode(asHost, BookingMode.create('request').data as BookingMode);
    listing.publish(asHost, CityRegistrationRule.unset(), at);

    expect(listing.changes()).toEqual([
      { fact: 'ListingDrafted', by: 'host-1', details: {} },
      { fact: 'BookingModeSet', by: 'host-1', details: { mode: 'request' } },
      { fact: 'ListingPublished', by: 'host-1', details: {} },
    ]);
  });

  it('tells a manager of its organisation as the author of what the manager did', () => {
    const drafted = Listing.create({ hostId: host, description });
    drafted.publish(asHost, CityRegistrationRule.unset(), at);
    const listing = Listing.fromSnapshot({ ...drafted.toSnapshot(), organisationId: 'org-1' });
    listing.suspend({ id: new Id('manager-1'), managesOrganisation: true });

    expect(listing.changes()).toEqual([{ fact: 'ListingSuspended', by: 'manager-1', details: {} }]);
  });

  it('tells what Akoste did on its own with no author, and an administrator as the author of a decision', () => {
    const listing = Listing.create({ hostId: host, description });
    listing.publish(asHost, CityRegistrationRule.unset(), at);
    listing.suspendByModeration();
    listing.reinstate(ReinstatementNote.create('Checked again').data as ReinstatementNote, new Id('admin-1'), at);

    expect(listing.changes().slice(-2)).toEqual([
      { fact: 'ListingSuspendedByModeration', by: null, details: {} },
      { fact: 'ListingReinstated', by: 'admin-1', details: { note: 'Checked again' } },
    ]);
  });

  it('tells nothing of a refused behaviour, nor of a fact that only repeats another', () => {
    const listing = Listing.create({ hostId: host, description });
    const refused = listing.suspend({ id: new Id('someone-else'), managesOrganisation: false });
    expect(refused.isFailure() && refused.error).toBeInstanceOf(NotYourListing);

    listing.openPhotoUploadLink(asHost, 'a'.repeat(43), at);
    expect(listing.changes().map(change => change.fact)).toEqual(['ListingDrafted']);
  });

  it('tells nothing when it is read back from storage', () => {
    const listing = Listing.fromSnapshot(Listing.create({ hostId: host, description }).toSnapshot());
    expect(listing.changes()).toEqual([]);
  });
});
