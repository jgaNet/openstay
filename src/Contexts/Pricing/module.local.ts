import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

import { organisationMembers, organisationOwners } from '@Contexts/Accounts/module.local';
import { listingHostQueries } from '@Contexts/Listings/module.local';
import {
  CreatePromotionCodeCommandEvent,
  CreatePromotionCodeCommandHandler,
  SetNightlyPricesCommandEvent,
  SetNightlyPricesCommandHandler,
  SetExtraGuestFeeCommandEvent,
  SetExtraGuestFeeCommandHandler,
  SetLastMinuteDiscountCommandEvent,
  SetLastMinuteDiscountCommandHandler,
} from '@Contexts/Pricing/Application/Commands';
import { GetPromotionCodesQueryHandler } from '@Contexts/Pricing/Application/Queries';
import { PostgresPromotionCodeRepository } from '@Contexts/Pricing/Infrastructure/Postgres/PostgresPromotionCodeRepository';
import { PostgresPromotionCodeQueries } from '@Contexts/Pricing/Infrastructure/Postgres/PostgresPromotionCodeQueries';
import { PostgresPromotionCodeUses } from '@Contexts/Pricing/Infrastructure/Postgres/PostgresPromotionCodeUses';
import { ExtraGuestFeeSetHandler } from '@Contexts/Pricing/Application/Events/ExtraGuestFeeSetHandler';
import { LastMinuteDiscountSetHandler } from '@Contexts/Pricing/Application/Events/LastMinuteDiscountSetHandler';
import { NightlyPricesSetHandler } from '@Contexts/Pricing/Application/Events/NightlyPricesSetHandler';
import { NightlyPricesSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/NightlyPricesEvents';
import { ExtraGuestFeeSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/ExtraGuestFeeEvents';
import { LastMinuteDiscountSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/LastMinuteDiscountEvents';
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

/** Promotion codes, their uses and their listing as a host reads it, over the application's database (docs/adr/0045-promotion-codes.md). */
const promotionCodes = new PostgresPromotionCodeRepository(applicationDatabase);
const promotionCodeQueries = new PostgresPromotionCodeQueries(applicationDatabase);

/** The uses of a promotion code, asked by Booking through its StayPrices port (the wiring of Booking passes it there). */
export const promotionCodeUses = new PostgresPromotionCodeUses(promotionCodes);

/**
 * The Pricing context: its rules are the terms of a listing's price: the extra-guest fee and the last-minute discount, each
 * set by its host or a manager of its organisation (docs/adr/0043-the-extra-guest-fee.md, docs/adr/0044-the-last-minute-discount.md).
 * It also decides which discount a stay takes, and owns the promotion codes a host gives (docs/adr/0045-promotion-codes.md).
 * The seasons and the weekly and monthly discounts are still Listings' and move here in a later step.
 */
export const localPricingModule = new Module({
  name: 'Pricing',
  commands: [
    {
      event: SetExtraGuestFeeCommandEvent,
      handlers: [new SetExtraGuestFeeCommandHandler(prices, listingHosts, collaborators)],
    },
    {
      event: SetLastMinuteDiscountCommandEvent,
      handlers: [new SetLastMinuteDiscountCommandHandler(prices, listingHosts, collaborators)],
    },
    {
      event: SetNightlyPricesCommandEvent,
      handlers: [new SetNightlyPricesCommandHandler(prices, listingHosts, collaborators)],
    },
    {
      event: CreatePromotionCodeCommandEvent,
      handlers: [new CreatePromotionCodeCommandHandler(promotionCodes, listingHosts, collaborators)],
    },
  ],
  queries: [new GetPromotionCodesQueryHandler(promotionCodeQueries, listingHosts, collaborators)],
  domainEvents: [
    { event: ExtraGuestFeeSetEvent, handlers: [new ExtraGuestFeeSetHandler()] },
    { event: LastMinuteDiscountSetEvent, handlers: [new LastMinuteDiscountSetHandler()] },
    { event: NightlyPricesSetEvent, handlers: [new NightlyPricesSetHandler()] },
  ],
});
