import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

import {
  SignInCommandEvent,
  SignInCommandHandler,
  SignUpCommandEvent,
  SignUpCommandHandler,
} from '@Contexts/Accounts/Application/Commands';
import {
  AddMemberCommandEvent,
  AddMemberCommandHandler,
  CreateOrganisationCommandEvent,
  CreateOrganisationCommandHandler,
  RemoveMemberCommandEvent,
  RemoveMemberCommandHandler,
} from '@Contexts/Accounts/Application/Commands';
import {
  ExportMyDataQueryHandler,
  GetMyAccountQueryHandler,
  GetMyOrganisationsQueryHandler,
  GetOrganisationQueryHandler,
} from '@Contexts/Accounts/Application/Queries';
import { travellerBookings, travellerFavourites, travellerReceipts } from '@Bootstrap/Fastify/travellerExport';
import { staysToCome } from '@Bootstrap/Fastify/accountsPorts';
import { CloseAccountCommandEvent, CloseAccountCommandHandler } from '@Contexts/Accounts/Application/Commands';
import { AccountClosedEvent } from '@Contexts/Accounts/Domain/Account/Events/AccountEvents';
import { AccountClosedHandler } from '@Contexts/Accounts/Application/Events/AccountClosedHandler';
import { ListingMovedToOrganisationIntegrationEventHandler } from '@Contexts/Accounts/Application/Events/ListingMovedToOrganisationIntegrationEventHandler';
import { ListingMovedToOrganisationIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingsIntegrationEvents';
import { PostgresOrganisationRepository } from '@Contexts/Accounts/Infrastructure/Postgres/PostgresOrganisationRepository';
import { RolesOrganisationHosts } from '@Contexts/Accounts/Infrastructure/Roles/RolesOrganisationHosts';
import { PostgresOrganisationQueries } from '@Contexts/Accounts/Infrastructure/Postgres/PostgresOrganisationQueries';
import { PostgresAccountRepository } from '@Contexts/Accounts/Infrastructure/Postgres/PostgresAccountRepository';
import { PostgresAccountQueries } from '@Contexts/Accounts/Infrastructure/Postgres/PostgresAccountQueries';
import { EmailAdministrators } from '@Contexts/Accounts/Infrastructure/Administrators/EmailAdministrators';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/Crypto/ScryptPasswordHasher';
import { HmacTokenIssuer } from '@Contexts/Accounts/Infrastructure/Crypto/HmacTokenIssuer';

/** Tokens are signed with the key the composition root gives once the database is open (see createApplication). */
export const accountTokens = new HmacTokenIssuer();

const accounts = new PostgresAccountRepository(applicationDatabase);
const queries = new PostgresAccountQueries(applicationDatabase);
const passwords = new ScryptPasswordHasher();

/** An organisation, and the read side over the same database: its owner and the listings it holds. */
const organisations = new PostgresOrganisationRepository(applicationDatabase);
const organisationQueries = new PostgresOrganisationQueries(applicationDatabase);

/** Who owns an organisation: what Listings adapts to its own Collaborators port. */
export const organisationOwners = organisationQueries;

/** Who is a member of an organisation, and with which permission: what Listings and Booking adapt to their own Collaborators ports. */
export const organisationMembers = organisationQueries;

/** What other contexts read of accounts' roles: the answer Listings adapts to its own Hosts port. */
export const accountRoles = queries;

/** What other contexts read of accounts' contact details: the answer Booking adapts to its own ContactDetails port. */
export const accountContacts = queries;

/** Who administers OpenStay: decided here from ADMIN_EMAILS, read when asked; what Payments adapts to its own Administrators port (docs/adr/0039-reconciliation-and-its-administrators.md). */
export const accountAdministrators = new EmailAdministrators(queries, () => process.env.ADMIN_EMAILS);

export const localAccountsModule = new Module({
  name: 'Accounts',
  commands: [
    { event: SignUpCommandEvent, handlers: [new SignUpCommandHandler(accounts, passwords)] },
    { event: SignInCommandEvent, handlers: [new SignInCommandHandler(accounts, passwords, accountTokens)] },
    {
      event: CreateOrganisationCommandEvent,
      handlers: [new CreateOrganisationCommandHandler(organisations, new RolesOrganisationHosts(queries))],
    },
    { event: AddMemberCommandEvent, handlers: [new AddMemberCommandHandler(organisations, accounts)] },
    { event: RemoveMemberCommandEvent, handlers: [new RemoveMemberCommandHandler(organisations)] },
    { event: CloseAccountCommandEvent, handlers: [new CloseAccountCommandHandler(accounts, staysToCome)] },
  ],
  domainEvents: [{ event: AccountClosedEvent, handlers: [new AccountClosedHandler()] }],
  queries: [
    new GetMyAccountQueryHandler(queries),
    new GetOrganisationQueryHandler(organisationQueries),
    new GetMyOrganisationsQueryHandler(organisationQueries),
    new ExportMyDataQueryHandler(queries, travellerBookings, travellerFavourites, travellerReceipts),
  ],
  integrationEvents: [
    {
      event: ListingMovedToOrganisationIntegrationEvent,
      handlers: [new ListingMovedToOrganisationIntegrationEventHandler(organisations)],
    },
  ],
});
