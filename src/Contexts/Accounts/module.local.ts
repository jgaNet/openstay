import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';
import { ListingMovedToOrganisationIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingIntegrationEvents';

import { SignUpCommandEvent } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';
import { SignUpCommandHandler } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandHandler';
import { CreateOrganisationCommandEvent } from '@Contexts/Accounts/Application/Commands/CreateOrganisation/CreateOrganisationCommandEvent';
import { CreateOrganisationCommandHandler } from '@Contexts/Accounts/Application/Commands/CreateOrganisation/CreateOrganisationCommandHandler';
import { AddMemberCommandEvent } from '@Contexts/Accounts/Application/Commands/AddMember/AddMemberCommandEvent';
import { AddMemberCommandHandler } from '@Contexts/Accounts/Application/Commands/AddMember/AddMemberCommandHandler';
import { RemoveMemberCommandEvent } from '@Contexts/Accounts/Application/Commands/RemoveMember/RemoveMemberCommandEvent';
import { RemoveMemberCommandHandler } from '@Contexts/Accounts/Application/Commands/RemoveMember/RemoveMemberCommandHandler';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAccount/GetMyAccountQueryHandler';
import { ExportMyDataQueryHandler } from '@Contexts/Accounts/Application/Queries/ExportMyData/ExportMyDataQueryHandler';
import { BookingAsTravellerBookings } from '@Contexts/Accounts/Infrastructure/BookingAsTravellerBookings';
import { BookingAsStaysToCome } from '@Contexts/Accounts/Infrastructure/BookingAsStaysToCome';
import { CloseAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/CloseAccount/CloseAccountCommandEvent';
import { CloseAccountCommandHandler } from '@Contexts/Accounts/Application/Commands/CloseAccount/CloseAccountCommandHandler';
import { PublishAccountClosedHandler } from '@Contexts/Accounts/Application/Events/PublishAccountClosedHandler';
import { AccountClosedEvent } from '@Contexts/Accounts/Domain/Events/AccountClosedEvent';
import { ListingsAsTravellerFavourites } from '@Contexts/Accounts/Infrastructure/ListingsAsTravellerFavourites';
import { PaymentsAsTravellerReceipts } from '@Contexts/Accounts/Infrastructure/PaymentsAsTravellerReceipts';
import { SignInQueryHandler } from '@Contexts/Accounts/Application/Queries/SignIn/SignInQueryHandler';
import { GetOrganisationQueryHandler } from '@Contexts/Accounts/Application/Queries/GetOrganisation/GetOrganisationQueryHandler';
import { GetMyOrganisationsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyOrganisations/GetMyOrganisationsQueryHandler';
import { RecordListingInOrganisationHandler } from '@Contexts/Accounts/Application/Events/RecordListingInOrganisationHandler';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/ScryptPasswordHasher';
import { SignedSessionTokens } from '@Contexts/Accounts/Infrastructure/SignedSessionTokens';
import { PostgresAccounts } from '@Contexts/Accounts/Infrastructure/PostgresAccounts';
import { PostgresOrganisations } from '@Contexts/Accounts/Infrastructure/PostgresOrganisations';
import { IAccountContacts } from '@Contexts/Accounts/Domain/Ports/IAccountContacts';
import { IAccountRoles } from '@Contexts/Accounts/Domain/Ports/IAccountRoles';
import { IOrganisationMemberships } from '@Contexts/Accounts/Domain/Ports/IOrganisationMemberships';
import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Ports/IOrganisationOwners';
import { IAccountAdministrators } from '@Contexts/Accounts/Domain/Ports/IAccountAdministrators';
import { AdministratorEmails } from '@Contexts/Accounts/Infrastructure/AdministratorEmails';

const database = PostgresDatabase.shared;
const accounts = new PostgresAccounts(database);
const organisations = new PostgresOrganisations(database);
const passwordHasher = new ScryptPasswordHasher();

/** The key that signs the tokens: made once and kept in the database, so a token outlives a restart. Read at the first token. */
export const sessionTokens = new SignedSessionTokens(() => database.secret('accounts.session-key'));

/** What another context reads of an account's roles: the read port Listings asks through (ADR 3). */
export const accountRoles: IAccountRoles = accounts;

/** What another context reads of an account's contact details: the email its owner signed up with (ADR 10). */
export const accountContacts: IAccountContacts = accounts;

/** Who is an administrator: the read port Payments asks through, decided from ADMIN_EMAILS (ADR 41). */
export const accountAdministrators: IAccountAdministrators = new AdministratorEmails(
  accountContacts,
  () => process.env.ADMIN_EMAILS ?? '',
);

/** Who owns an organisation: the read port Listings asks through, to decide a move into one (ADR 27). */
export const organisationOwners: IOrganisationOwners = organisations;

/** What a member may do on an organisation's listings: the read port Listings and Booking ask through (ADR 28). */
export const organisationMemberships: IOrganisationMemberships = organisations;

/**
 * The Accounts context. The export of a traveller's data (feature 49) reads Booking, Listings and Payments through the ports Accounts
 * owns, answered by adapters over their read ports (ADR 53). The composition root gives those read ports here: Booking, Listings and
 * Payments already import this wiring for the roles they read, so this one must not import theirs back, or the two would cycle.
 */
export function createAccountsModule({
  travellerBookings,
  travellerFavourites,
  travellerReceipts,
  staysToCome,
}: {
  travellerBookings: ConstructorParameters<typeof BookingAsTravellerBookings>[0];
  travellerFavourites: ConstructorParameters<typeof ListingsAsTravellerFavourites>[0];
  travellerReceipts: ConstructorParameters<typeof PaymentsAsTravellerReceipts>[0];
  /** Booking's read port for the stays an account has to come, which a closing is refused while (feature 50, ADR 54). */
  staysToCome: ConstructorParameters<typeof BookingAsStaysToCome>[0];
}): Module {
  return new Module({
    name: 'Accounts',
    commands: [
      {
        event: SignUpCommandEvent,
        handlers: [new SignUpCommandHandler(accounts, passwordHasher)],
      },
      {
        event: CreateOrganisationCommandEvent,
        handlers: [new CreateOrganisationCommandHandler(organisations)],
      },
      {
        event: AddMemberCommandEvent,
        handlers: [new AddMemberCommandHandler(organisations, accounts)],
      },
      {
        event: RemoveMemberCommandEvent,
        handlers: [new RemoveMemberCommandHandler(organisations)],
      },
      {
        event: CloseAccountCommandEvent,
        handlers: [new CloseAccountCommandHandler(accounts, new BookingAsStaysToCome(staysToCome))],
      },
    ],
    domainEvents: [{ event: AccountClosedEvent, handlers: [new PublishAccountClosedHandler()] }],
    queries: [
      new GetMyAccountQueryHandler(accounts),
      new SignInQueryHandler(accounts, passwordHasher, sessionTokens),
      new GetOrganisationQueryHandler(organisations),
      new GetMyOrganisationsQueryHandler(organisations),
      new ExportMyDataQueryHandler(
        accounts,
        new BookingAsTravellerBookings(travellerBookings),
        new ListingsAsTravellerFavourites(travellerFavourites),
        new PaymentsAsTravellerReceipts(travellerReceipts),
      ),
    ],
    integrationEvents: [
      {
        event: ListingMovedToOrganisationIntegrationEvent,
        handlers: [new RecordListingInOrganisationHandler(organisations)],
      },
    ],
  });
}
