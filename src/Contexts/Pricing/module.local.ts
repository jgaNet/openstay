import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

import { organisationMembers, organisationOwners } from '@Contexts/Accounts/module.local';
import { listingHostQueries } from '@Contexts/Listings/module.local';
import { SetExtraGuestFeeCommandEvent, SetExtraGuestFeeCommandHandler } from '@Contexts/Pricing/Application/Commands';
import { ExtraGuestFeeSetHandler } from '@Contexts/Pricing/Application/Events/ExtraGuestFeeSetHandler';
import { ExtraGuestFeeSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/ExtraGuestFeeEvents';
import { PostgresListingPricesRepository } from '@Contexts/Pricing/Infrastructure/Postgres/PostgresListingPricesRepository';
import { PostgresStayPriceQueries } from '@Contexts/Pricing/Infrastructure/Postgres/PostgresStayPriceQueries';
import { ListingsHosts } from '@Contexts/Pricing/Infrastructure/Listings/ListingsHosts';
import { AccountsCollaborators } from '@Contexts/Pricing/Infrastructure/Accounts/AccountsCollaborators';

/** The listings' prices, over the application's database (docs/adr/0043-the-extra-guest-fee.md). */
const prices = new PostgresListingPricesRepository(applicationDatabase);

/** Whose a listing is is Listings' fact, asked through Pricing's own ListingHosts port. */
const listingHosts = new ListingsHosts(listingHostQueries);

/** Who manages an organisation is Accounts' fact, asked through Pricing's own Collaborators port. */
const collaborators = new AccountsCollaborators(organisationOwners, organisationMembers);

/** The price lines a stay adds, as Booking's StayPrices port reads them (the wiring of Booking passes it there). */
export const stayPriceQueries = new PostgresStayPriceQueries(applicationDatabase);

/**
 * The Pricing context: its first rule is the extra-guest fee of a listing, set by its host or a manager of its
 * organisation (docs/adr/0043-the-extra-guest-fee.md). The seasons and the discounts are still Listings' and move here in a
 * later step.
 */
export const localPricingModule = new Module({
  name: 'Pricing',
  commands: [
    {
      event: SetExtraGuestFeeCommandEvent,
      handlers: [new SetExtraGuestFeeCommandHandler(prices, listingHosts, collaborators)],
    },
  ],
  domainEvents: [{ event: ExtraGuestFeeSetEvent, handlers: [new ExtraGuestFeeSetHandler()] }],
});
