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
  GetMyAccountQueryHandler,
  GetMyOrganisationsQueryHandler,
  GetOrganisationQueryHandler,
} from '@Contexts/Accounts/Application/Queries';
import { ListingMovedToOrganisationIntegrationEventHandler } from '@Contexts/Accounts/Application/Events/ListingMovedToOrganisationIntegrationEventHandler';
import { ListingMovedToOrganisationIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingsIntegrationEvents';
import { SqliteOrganisationRepository } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteOrganisationRepository';
import { RolesOrganisationHosts } from '@Contexts/Accounts/Infrastructure/Roles/RolesOrganisationHosts';
import { SqliteOrganisationQueries } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteOrganisationQueries';
import { SqliteAccountRepository } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteAccountRepository';
import { SqliteAccountQueries } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteAccountQueries';
import { EmailAdministrators } from '@Contexts/Accounts/Infrastructure/Administrators/EmailAdministrators';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/Crypto/ScryptPasswordHasher';
import { HmacTokenIssuer } from '@Contexts/Accounts/Infrastructure/Crypto/HmacTokenIssuer';
import { accountTokenSecret } from '@Contexts/Accounts/Infrastructure/Crypto/accountTokenSecret';

/** Tokens are signed with TOKEN_SECRET when it is set, else with the key the database keeps. */
export const accountTokens = new HmacTokenIssuer(
  () => process.env.TOKEN_SECRET || accountTokenSecret(applicationDatabase),
);

const accounts = new SqliteAccountRepository(applicationDatabase);
const queries = new SqliteAccountQueries(applicationDatabase);
const passwords = new ScryptPasswordHasher();

/** An organisation, and the read side over the same database: its owner and the listings it holds. */
const organisations = new SqliteOrganisationRepository(applicationDatabase);
const organisationQueries = new SqliteOrganisationQueries(applicationDatabase);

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
  ],
  queries: [
    new GetMyAccountQueryHandler(queries),
    new GetOrganisationQueryHandler(organisationQueries),
    new GetMyOrganisationsQueryHandler(organisationQueries),
  ],
  integrationEvents: [
    {
      event: ListingMovedToOrganisationIntegrationEvent,
      handlers: [new ListingMovedToOrganisationIntegrationEventHandler(organisations)],
    },
  ],
});
