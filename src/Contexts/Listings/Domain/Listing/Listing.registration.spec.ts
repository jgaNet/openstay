import { Id } from '@Architecture/Domain';

import { CityRegistrationRule } from './CityRegistrationRule';
import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { RegistrationNumber } from './RegistrationNumber';
import { RegistrationNumberDoesNotMatch, RegistrationNumberRequired } from './ListingExceptions';

const description = (city = 'Lisbon') =>
  ListingDescription.create({
    title: 'A flat by the harbour',
    city,
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  }).data as ListingDescription;

const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const at = new Date('2026-05-01T09:00:00.000Z');
const number = (text: string) => RegistrationNumber.create(text).data as RegistrationNumber;
const lisbon = CityRegistrationRule.create({ required: true, pattern: '[A-Z]{2}\\d{3}' }).data as CityRegistrationRule;

function draft(): Listing {
  const listing = Listing.create({ hostId: host, description: description() });
  listing.pullDomainEvents();
  return listing;
}

describe('Listing registration number (feature 79)', () => {
  it('is null until the host sets it, then kept as given and recorded', () => {
    const listing = draft();
    expect(listing.registrationNumber).toBeNull();
    expect(listing.setRegistrationNumber(asHost, number('AL123')).isSuccess()).toBe(true);
    expect(listing.toSnapshot().registrationNumber).toBe('AL123');
    expect(listing.pullDomainEvents()).toEqual([expect.objectContaining({ name: 'RegistrationNumberSetEvent' })]);
  });

  it('is refused to a stranger, and in an archived listing', () => {
    const listing = draft();
    expect(
      listing.setRegistrationNumber({ id: new Id('someone'), managesOrganisation: false }, number('AL123')).isFailure(),
    ).toBe(true);
    listing.archive(asHost);
    expect(listing.setRegistrationNumber(asHost, number('AL123')).isFailure()).toBe(true);
  });

  it('is refused at publication when the city requires one and the listing has none', () => {
    const listing = draft();
    const refused = listing.publish(asHost, lisbon, at);
    expect(refused.isFailure()).toBe(true);
    expect(refused.error).toBeInstanceOf(RegistrationNumberRequired);
    expect(listing.status).toBe('draft');
  });

  it('is refused at publication when the number does not match the city format', () => {
    const listing = draft();
    listing.setRegistrationNumber(asHost, number('al123'));
    const refused = listing.publish(asHost, lisbon, at);
    expect(refused.error).toBeInstanceOf(RegistrationNumberDoesNotMatch);
    expect(listing.status).toBe('draft');
  });

  it('is published when the number matches, and any number is published in a city with no rule', () => {
    const listing = draft();
    listing.setRegistrationNumber(asHost, number('AL123'));
    expect(listing.publish(asHost, lisbon, at).isSuccess()).toBe(true);

    const unruled = draft();
    expect(unruled.publish(asHost, CityRegistrationRule.unset(), at).isSuccess()).toBe(true);
  });

  it('keeps a published listing published when its city later requires a number it does not have', () => {
    const listing = draft();
    listing.publish(asHost, CityRegistrationRule.unset(), at);
    listing.pullDomainEvents();
    expect(listing.status).toBe('published');
    expect(listing.registrationNumber).toBeNull();
  });
});
