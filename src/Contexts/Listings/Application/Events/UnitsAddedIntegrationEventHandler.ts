import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Currency } from '@SharedKernel/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { UnitsAddedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { ICityRegistrations } from '@Contexts/Listings/Application/Ports/ICityRegistrations';
import { ITermsAcceptances } from '@Contexts/Listings/Application/Ports/ITermsAcceptances';
import { acceptedTerms } from '@Contexts/Listings/Domain/Listing/AcceptedTerms';
import { CityRegistrationRule } from '@Contexts/Listings/Domain/Listing/CityRegistrationRule';
import { Country } from '@Contexts/Listings/Domain/Listing/Country';
import { Language } from '@Contexts/Listings/Domain/Listing/Language';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { CancellationPolicy, ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingTranslation } from '@Contexts/Listings/Domain/Listing/ListingTranslation';
import { Location } from '@Contexts/Listings/Domain/Listing/Location';
import { ITimeZoneLocator } from '@Contexts/Listings/Application/Ports/ITimeZoneLocator';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

/**
 * The reaction to Hotels' word that units were added to a room type (ADR 109, the hotels storm): each unit is an ordinary listing,
 * drafted on the id Hotels announced (DOMAIN-IDENTITY), hosted by the owner of the establishment's organisation and moved into it as a
 * host would move it (ADR 26), written with the type's title and description, with no cleaning fee and the flexible policy (its host
 * changes them on the listing's own routes), in the type's language, or the language of the account that added the units when the type
 * has none (as a listing that account drafts), with the type's translations in its other languages (ADR 126), kept out of the search on its own (ListingUnlisted), and published as its host would
 * publish it: when the account that added the units accepted the terms in force (request 98) and the city's registration rule is met
 * (feature 79). A unit whose city requires a registration number is left a draft, out of the search: its host gives it a number and
 * publishes it through the listing's own routes, and Hotels offers no draft unit to a traveller. When the fact carries the establishment's
 * point, each unit is placed there as its host would place it (the establishment-location storm, ListingLocated). Everything is saved in
 * the reaction's transaction; a unit already drafted, the same fact delivered twice, is left as it is.
 */
export class UnitsAddedIntegrationEventHandler extends EventHandler<UnitsAddedIntegrationEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly cityRegistrations: ICityRegistrations,
    private readonly termsAcceptances: ITermsAcceptances,
    private readonly clock: Clock,
    private readonly zones: ITimeZoneLocator,
    private readonly hosts: IHosts,
  ) {
    super();
  }

  async execute(event: UnitsAddedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    const description = ListingDescription.create({
      title: p.title,
      city: p.city,
      capacity: p.capacity,
      nightlyPrice: p.nightlyPrice,
      cleaningFee: 0,
      cancellationPolicy: CancellationPolicy.FLEXIBLE,
    });
    if (description.isFailure()) return description;
    const country = Country.create(p.country);
    if (country.isFailure()) return country;
    const currency = Currency.create(p.currency);
    if (currency.isFailure()) return currency;
    let location: Location | null = null;
    if (p.location) {
      const made = Location.create(p.location);
      if (made.isFailure()) return made;
      location = made.data;
    }
    const zoneThere =
      location === null ? null : await this.zones.zoneAt(location.value.latitude, location.value.longitude);

    // Written in the type's language; a type given none is in the language of the account that added the units, as a listing it drafts.
    const tag = p.language ?? (await this.hosts.languageOf(p.addedBy));
    const written = tag === null ? null : Language.create(tag);
    const language = written !== null && written.isSuccess() ? written.data : Language.default();

    const host = new Id(p.hostId);
    const asHost = { id: host, managesOrganisation: false };
    const rule = CityRegistrationRule.create(await this.cityRegistrations.registrationOf(p.city));
    const terms = acceptedTerms(await this.termsAcceptances.of(p.addedBy));
    const at = this.clock();
    // The type's other languages, each written on every unit as its host would translate it (ADR 126).
    const others: ListingTranslation[] = [];
    for (const each of p.translations ?? []) {
      const tagged = Language.create(each.language);
      if (tagged.isFailure()) return tagged;
      const other = ListingTranslation.create({
        language: tagged.data,
        title: each.name,
        description: each.description,
      });
      if (other.isFailure()) return other;
      others.push(other.data);
    }

    for (const unitId of p.unitIds) {
      if (await this.listings.findById(unitId)) continue;

      const listing = Listing.create({
        id: new Id(unitId),
        hostId: host,
        description: description.data,
        country: country.data,
        currency: currency.data,
        language,
      });
      const moved = listing.moveToOrganisation(host, new Id(p.organisationId));
      if (moved.isFailure()) return moved;
      if (p.description !== '') {
        const text = ListingTranslation.create({
          language: listing.defaultLanguage,
          title: p.title,
          description: p.description,
        });
        if (text.isFailure()) return text;
        const translated = listing.translate(asHost, text.data);
        if (translated.isFailure()) return translated;
      }
      for (const other of others) {
        const translated = listing.translate(asHost, other);
        if (translated.isFailure()) return translated;
      }
      listing.unlist();
      if (location !== null) {
        const placed = listing.locate(asHost, location, zoneThere);
        if (placed.isFailure()) return placed;
      }
      // Published as its host would publish it; a rule it does not meet leaves it a draft, never a failed reaction.
      if (rule.isSuccess() && terms.isSuccess()) listing.publish(asHost, rule.data, at);

      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
      publishDomainEvents(listing, context);
    }
    return Result.ok();
  }
}
